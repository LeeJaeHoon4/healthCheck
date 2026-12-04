import {
  defaultMedicationSlot,
  DOSE,
  futureError,
  localDate,
  MEDICATION_SLOT_LABEL,
  type MedicationSlot,
} from '@hc/shared';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { Chips } from '../../components/Chips';
import { Dialog } from '../../components/Dialog';
import { Field, FormPage, formStyles as f } from '../../components/FormPage';
import { useToast } from '../../components/Toast';
import { ApiError } from '../../lib/api';
import { fromInputValue, toInputValue } from '../../lib/datetime';
import {
  type Medication,
  type MedLog,
  recordApi,
  useInvalidateRecords,
  useMedications,
  useMedLogs,
  useToday,
} from '../../lib/records';
import { errorMessage, useDeleteWithUndo } from '../useRecordActions';
import styles from './MedsPage.module.css';

const SLOT_OPTIONS = (['MORNING', 'EVENING'] as const).map((v) => ({
  value: v,
  label: MEDICATION_SLOT_LABEL[v],
}));

interface Row {
  id: number;
  name: string;
  insulin: boolean;
  defaultDose: number | null;
}

type DialogState = null | { kind: 'dup'; message: string; date: string } | { kind: 'delete' };

interface Initial {
  slot: MedicationSlot;
  checked: Record<number, boolean>;
  doses: Record<number, number>;
  at: string;
  memo: string;
}

function defaultsFor(meds: Medication[], s: MedicationSlot) {
  const list = meds.filter((m) => (s === 'MORNING' ? m.morning : m.evening));
  return {
    checked: Object.fromEntries(list.map((m) => [m.id, true])) as Record<number, boolean>,
    doses: Object.fromEntries(
      list.filter((m) => m.defaultDose != null).map((m) => [m.id, m.defaultDose!]),
    ) as Record<number, number>,
  };
}

/** SCR-03 약·인슐린 체크 (+ SCR-12 수정 모드: /edit/meds/:date/:slot) */
export function MedsPage() {
  const { today, timeZone } = useToday();
  const params = useParams();
  const [search] = useSearchParams();
  const [openedAt] = useState(() => new Date());
  const edit =
    params.date && (params.slot === 'MORNING' || params.slot === 'EVENING')
      ? { date: params.date, slot: params.slot as MedicationSlot }
      : undefined;

  const meds = useMedications();
  const logDate = edit?.date ?? today;
  const logs = useMedLogs(logDate, logDate);

  const initial = useMemo<Initial | null>(() => {
    if (!meds.data) return null;
    if (edit) {
      if (!logs.data) return null;
      const group = logs.data.filter((l) => l.slot === edit.slot);
      const first = group[0];
      if (!first) return null;
      return {
        slot: edit.slot,
        checked: Object.fromEntries(group.map((l) => [l.medicationId, true])),
        doses: Object.fromEntries(
          group.filter((l) => l.dose != null).map((l) => [l.medicationId, l.dose!]),
        ),
        at: toInputValue(new Date(first.takenAt)),
        memo: first.memo ?? '',
      };
    }
    const q = search.get('slot');
    const slot: MedicationSlot =
      q === 'MORNING' || q === 'EVENING' ? q : defaultMedicationSlot(openedAt, timeZone);
    return { slot, ...defaultsFor(meds.data, slot), at: toInputValue(openedAt), memo: '' };
    // edit는 매번 새 객체라 date·slot 값으로 비교한다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meds.data, logs.data, edit?.date, edit?.slot, search, timeZone, openedAt]);

  if (edit && logs.data && !logs.data.some((l) => l.slot === edit.slot)) {
    return <p style={{ padding: 40, textAlign: 'center' }}>기록을 찾을 수 없어요.</p>;
  }
  if (!initial || !meds.data) return null;
  return (
    <MedsForm
      initial={initial}
      edit={edit}
      flow={search.get('flow') === 'morning'}
      meds={meds.data}
      logs={logs.data ?? []}
      today={today}
      timeZone={timeZone}
    />
  );
}

function MedsForm({
  initial,
  edit,
  flow,
  meds,
  logs,
  today,
  timeZone,
}: {
  initial: Initial;
  edit?: { date: string; slot: MedicationSlot };
  flow: boolean;
  meds: Medication[];
  logs: MedLog[];
  today: string;
  timeZone: string;
}) {
  const navigate = useNavigate();
  const toast = useToast();
  const invalidate = useInvalidateRecords();
  const deleteWithUndo = useDeleteWithUndo();
  const editing = edit != null;

  const [slot, setSlot] = useState<MedicationSlot>(initial.slot);
  const [checked, setChecked] = useState(initial.checked);
  const [doses, setDoses] = useState(initial.doses);
  const [at, setAt] = useState(initial.at);
  const [memo, setMemo] = useState(initial.memo);
  const [maxAt] = useState(() => toInputValue(new Date()));
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [saving, setSaving] = useState(false);

  /** 오늘(수정이면 그 날) 이 구분의 기록 */
  const groupLogs = useMemo(
    () => logs.filter((l) => l.slot === (edit?.slot ?? slot)),
    [logs, edit?.slot, slot],
  );

  /** 이 구분에 표시할 약: 등록된 약 + (수정 모드) 기록에만 있는 지운 약 */
  const rows: Row[] = useMemo(() => {
    const list: Row[] = meds
      .filter((m) => (slot === 'MORNING' ? m.morning : m.evening))
      .map((m) => ({
        id: m.id,
        name: m.name,
        insulin: m.kind === 'INSULIN',
        defaultDose: m.defaultDose,
      }));
    if (editing) {
      for (const l of groupLogs) {
        if (!list.some((r) => r.id === l.medicationId)) {
          list.push({
            id: l.medicationId,
            name: l.name,
            insulin: l.kind === 'INSULIN',
            defaultDose: null,
          });
        }
      }
    }
    return list;
  }, [meds, slot, editing, groupLogs]);

  const changeSlot = (s: MedicationSlot) => {
    setSlot(s);
    if (!editing) {
      const d = defaultsFor(meds, s);
      setChecked(d.checked);
      setDoses(d.doses);
    }
  };

  const selected = rows.filter((r) => checked[r.id]);
  const alreadyToday = !editing && groupLogs.length > 0;

  async function submit() {
    const takenAt = fromInputValue(at);
    if (!takenAt) return setError('투여 시각을 확인해 주세요');
    const timeErr = futureError(takenAt);
    if (timeErr) return setError(timeErr);
    const missing = selected.find((r) => r.insulin && !doses[r.id]);
    if (missing) return setError(`${missing.name} 용량을 입력해 주세요`);
    setSaving(true);
    setError(null);
    const body = {
      slot,
      takenAt: takenAt.toISOString(),
      items: selected.map((r) => ({
        medicationId: r.id,
        dose: r.insulin ? doses[r.id] : null,
      })),
      memo: memo.trim() || null,
    };
    try {
      if (editing) {
        await recordApi.updateMedLogs(edit.date, edit.slot, body);
      } else {
        await recordApi.createMedLogs(body);
      }
      await invalidate();
      toast('저장했어요');
      if (editing) navigate('/', { replace: true });
      else if (flow) navigate('/new/meal?type=BREAKFAST&flow=morning', { replace: true });
      else
        navigate(`/new/meal?type=${slot === 'MORNING' ? 'BREAKFAST' : 'DINNER'}`, {
          replace: true,
        });
    } catch (e) {
      if (e instanceof ApiError && e.code === 'DUPLICATE_MED_SLOT') {
        setDialog({ kind: 'dup', message: e.message, date: localDate(takenAt, timeZone) });
      } else {
        setError(errorMessage(e));
      }
    } finally {
      setSaving(false);
    }
  }

  const onDelete = () =>
    deleteWithUndo(async () => {
      const { ids } = await recordApi.removeMedGroup(edit!.date, edit!.slot);
      return () => recordApi.restoreMedLogs(ids);
    });

  const noMeds = rows.length === 0;

  return (
    <FormPage
      title="약·인슐린"
      step={flow ? '2/3' : undefined}
      editing={editing}
      submitLabel={saving ? '저장 중…' : flow ? '저장하고 다음' : '저장'}
      submitDisabled={saving || selected.length === 0}
      onSubmit={() => void submit()}
      onDelete={editing ? () => setDialog({ kind: 'delete' }) : undefined}
    >
      <Field label="투여 구분">
        <Chips label="투여 구분" options={SLOT_OPTIONS} value={slot} onChange={changeSlot} />
      </Field>

      {alreadyToday && (
        <p className={f.info}>
          오늘 {MEDICATION_SLOT_LABEL[slot]} 약은 이미 기록했어요.{' '}
          <Link to={`/edit/meds/${today}/${slot}`} replace>
            기록 수정하기
          </Link>
        </p>
      )}

      {noMeds ? (
        <div className={styles.empty}>
          <p>{MEDICATION_SLOT_LABEL[slot]}에 먹는 약이 아직 없어요.</p>
          <Link to="/settings/meds">약 목록에 추가하기</Link>
        </div>
      ) : (
        <ul className={styles.list}>
          {rows.map((r) => {
            const on = !!checked[r.id];
            const dose = doses[r.id] ?? r.defaultDose ?? 1;
            const changed = r.insulin && r.defaultDose != null && dose !== r.defaultDose;
            return (
              <li key={r.id} className={`${styles.row} ${on ? styles.on : ''}`}>
                <label className={styles.check}>
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={(e) => setChecked((c) => ({ ...c, [r.id]: e.target.checked }))}
                  />
                  <span className={styles.box} aria-hidden="true" />
                  <span className={styles.name}>
                    {r.name}
                    {r.insulin && <span className={styles.tag}>인슐린</span>}
                  </span>
                </label>
                {r.insulin && on && (
                  <div className={styles.dose}>
                    <button
                      type="button"
                      aria-label="용량 줄이기"
                      disabled={dose <= DOSE.min}
                      onClick={() => setDoses((d) => ({ ...d, [r.id]: dose - 1 }))}
                    >
                      −
                    </button>
                    <span className={changed ? styles.changed : undefined}>
                      {dose}
                      <small>단위</small>
                    </span>
                    <button
                      type="button"
                      aria-label="용량 늘리기"
                      disabled={dose >= DOSE.max}
                      onClick={() => setDoses((d) => ({ ...d, [r.id]: dose + 1 }))}
                    >
                      +
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <Field label="투여 시각">
        <input
          type="datetime-local"
          className={f.input}
          value={at}
          max={maxAt}
          onChange={(e) => setAt(e.target.value)}
        />
      </Field>

      <Field label="메모 (선택)">
        <input
          className={f.input}
          value={memo}
          maxLength={200}
          onChange={(e) => setMemo(e.target.value)}
        />
      </Field>

      {error && (
        <p className={f.error} role="alert">
          {error}
        </p>
      )}

      {dialog?.kind === 'dup' && (
        <Dialog
          title={dialog.message}
          confirmLabel="기록 수정하기"
          cancelLabel="닫기"
          onCancel={() => setDialog(null)}
          onConfirm={() => navigate(`/edit/meds/${dialog.date}/${slot}`, { replace: true })}
        />
      )}
      {dialog?.kind === 'delete' && (
        <Dialog
          title={`${edit ? MEDICATION_SLOT_LABEL[edit.slot] : ''} 약 기록을 지울까요?`}
          confirmLabel="삭제"
          danger
          onCancel={() => setDialog(null)}
          onConfirm={() => {
            setDialog(null);
            void onDelete();
          }}
        >
          이 날 체크한 약이 모두 지워져요.
        </Dialog>
      )}
    </FormPage>
  );
}
