import { MEDICATION_KIND_LABEL, type MedicationKind } from '@hc/shared';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '../../components/Button';
import { Chips } from '../../components/Chips';
import { Dialog } from '../../components/Dialog';
import { formStyles as f } from '../../components/FormPage';
import { Sheet } from '../../components/Sheet';
import { useToast } from '../../components/Toast';
import { type Medication, useMedicationMutations, useMedications } from '../../lib/records';
import { errorMessage } from '../useRecordActions';
import styles from './MedicationsPage.module.css';

const KIND_OPTIONS = (['PILL', 'INSULIN'] as const).map((v) => ({
  value: v,
  label: MEDICATION_KIND_LABEL[v],
}));

interface Draft {
  id?: number;
  name: string;
  kind: MedicationKind;
  morning: boolean;
  evening: boolean;
  defaultDose: string;
}

const emptyDraft: Draft = {
  name: '',
  kind: 'PILL',
  morning: true,
  evening: false,
  defaultDose: '',
};

/** 약 목록 관리 (SCR-07 '약 목록' 부분을 M2에서 먼저) */
export function MedicationsPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const meds = useMedications();
  const { save, remove } = useMedicationMutations();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Medication | null>(null);

  const open = (m?: Medication) => {
    setError(null);
    setDraft(
      m
        ? {
            id: m.id,
            name: m.name,
            kind: m.kind,
            morning: m.morning,
            evening: m.evening,
            defaultDose: m.defaultDose?.toString() ?? '',
          }
        : emptyDraft,
    );
  };

  const onSave = () => {
    if (!draft) return;
    const dose = draft.defaultDose ? Number(draft.defaultDose) : null;
    save.mutate(
      {
        id: draft.id,
        body: {
          name: draft.name.trim(),
          kind: draft.kind,
          morning: draft.morning,
          evening: draft.evening,
          defaultDose: draft.kind === 'INSULIN' ? dose : null,
        },
      },
      {
        onSuccess: () => {
          setDraft(null);
          toast('저장했어요');
        },
        onError: (e) => setError(errorMessage(e)),
      },
    );
  };

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <button
          type="button"
          className={styles.back}
          aria-label="뒤로"
          onClick={() => navigate(-1)}
        >
          <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
            <path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="2.2" />
          </svg>
        </button>
        <h1>약 목록</h1>
      </header>

      {meds.data?.length === 0 && (
        <p className={styles.empty}>
          먹는 약과 인슐린을 등록하면
          <br />
          약·인슐린 체크 화면에 나와요.
        </p>
      )}

      <ul className={styles.list}>
        {meds.data?.map((m) => (
          <li key={m.id}>
            <button type="button" className={styles.item} onClick={() => open(m)}>
              <span className={styles.name}>{m.name}</span>
              <span className={styles.meta}>
                {MEDICATION_KIND_LABEL[m.kind]} ·{' '}
                {[m.morning && '아침', m.evening && '저녁'].filter(Boolean).join('·')}
                {m.kind === 'INSULIN' && ` · 기본 ${m.defaultDose}단위`}
              </span>
            </button>
          </li>
        ))}
      </ul>

      <Button variant="secondary" onClick={() => open()}>
        + 약 추가
      </Button>

      {draft && (
        <Sheet title={draft.id ? '약 수정' : '약 추가'} onClose={() => setDraft(null)}>
          <div className={styles.form}>
            <label className={styles.label}>
              이름
              <input
                className={f.input}
                value={draft.name}
                maxLength={30}
                placeholder="예: 메트포르민 500mg"
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            </label>
            <div className={styles.label}>
              종류
              <Chips
                label="종류"
                options={KIND_OPTIONS}
                value={draft.kind}
                onChange={(kind) => setDraft({ ...draft, kind })}
              />
            </div>
            <div className={styles.label}>
              투여 구분 (하나 이상)
              <div className={styles.toggles}>
                {(['morning', 'evening'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={draft[k]}
                    className={`${styles.toggle} ${draft[k] ? styles.on : ''}`}
                    onClick={() => setDraft({ ...draft, [k]: !draft[k] })}
                  >
                    {k === 'morning' ? '아침' : '저녁'}
                  </button>
                ))}
              </div>
            </div>
            {draft.kind === 'INSULIN' && (
              <label className={styles.label}>
                기본 용량 (단위)
                <input
                  className={f.input}
                  inputMode="numeric"
                  value={draft.defaultDose}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      defaultDose: e.target.value.replace(/\D/g, '').slice(0, 3),
                    })
                  }
                />
              </label>
            )}
            {error && <p className={f.error}>{error}</p>}
            <div className={styles.sheetButtons}>
              {draft.id && (
                <button
                  type="button"
                  className={styles.remove}
                  onClick={() => {
                    setDeleting(meds.data?.find((m) => m.id === draft.id) ?? null);
                    setDraft(null);
                  }}
                >
                  삭제
                </button>
              )}
              <Button onClick={onSave} disabled={save.isPending || !draft.name.trim()}>
                저장
              </Button>
            </div>
          </div>
        </Sheet>
      )}

      {deleting && (
        <Dialog
          title={`${deleting.name}을(를) 목록에서 지울까요?`}
          confirmLabel="삭제"
          danger
          onCancel={() => setDeleting(null)}
          onConfirm={() => {
            remove.mutate(deleting.id, {
              onSuccess: () => toast('목록에서 지웠어요'),
              onError: (e) => toast(errorMessage(e)),
            });
            setDeleting(null);
          }}
        >
          지난 투여 기록은 그대로 남아요.
        </Dialog>
      )}
    </main>
  );
}
