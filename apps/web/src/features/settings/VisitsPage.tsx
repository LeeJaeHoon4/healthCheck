import { formatDateKo, VisitInput } from '@hc/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { formStyles as f } from '../../components/FormPage';
import { Sheet } from '../../components/Sheet';
import { useToast } from '../../components/Toast';
import { api } from '../../lib/api';
import { useToday } from '../../lib/records';
import { errorMessage } from '../useRecordActions';
import { SubPage } from './parts';
import styles from './Settings.module.css';

interface Visit {
  id: number;
  visitDate: string;
  memo: string | null;
}

/** SCR-14 진료일 관리. 가장 최근 지난 진료일이 리포트 '지난 진료 이후'의 시작일 */
export function VisitsPage() {
  const { today } = useToday();
  const qc = useQueryClient();
  const toast = useToast();
  const visits = useQuery({
    queryKey: ['visits'],
    queryFn: () => api<{ visits: Visit[] }>('/api/visits'),
    select: (d) => d.visits,
  });
  const [draft, setDraft] = useState<{ id?: number; visitDate: string; memo: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Visit | null>(null);

  const done = () => {
    void qc.invalidateQueries({ queryKey: ['visits'] });
    void qc.invalidateQueries({ queryKey: ['report'] });
  };

  const save = useMutation({
    mutationFn: (d: NonNullable<typeof draft>) => {
      const body = JSON.stringify({ visitDate: d.visitDate, memo: d.memo });
      return d.id
        ? api(`/api/visits/${d.id}`, { method: 'PATCH', body })
        : api('/api/visits', { method: 'POST', body });
    },
    onSuccess: () => {
      done();
      setDraft(null);
      toast('저장했어요');
    },
    onError: (e) => setError(errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: (id: number) => api(`/api/visits/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      done();
      toast('지웠어요');
    },
    onError: (e) => toast(errorMessage(e)),
  });

  const lastPast = visits.data?.find((v) => v.visitDate <= today);

  return (
    <SubPage title="진료일">
      <p className={styles.footerNote} style={{ textAlign: 'left' }}>
        리포트의 &lsquo;지난 진료 이후&rsquo;는 가장 최근에 지난 진료일부터 계산해요.
      </p>
      {visits.data?.length === 0 && (
        <p className={styles.footerNote}>아직 등록한 진료일이 없어요.</p>
      )}
      {!!visits.data?.length && (
        <div className={styles.card}>
          {visits.data.map((v) => (
            <button
              key={v.id}
              type="button"
              className={styles.row}
              style={{
                width: '100%',
                border: 0,
                background: 'none',
                font: 'inherit',
                textAlign: 'left',
              }}
              onClick={() => {
                setError(null);
                setDraft({ id: v.id, visitDate: v.visitDate, memo: v.memo ?? '' });
              }}
            >
              <span className={styles.rowLabel}>
                <span>
                  {formatDateKo(v.visitDate)}
                  {v.visitDate > today && <span className={styles.badge}>예정</span>}
                  {v.id === lastPast?.id && (
                    <span
                      className={styles.badge}
                      style={{
                        background: 'var(--color-primary-light)',
                        color: 'var(--color-primary)',
                      }}
                    >
                      지난 진료
                    </span>
                  )}
                </span>
                {v.memo && <small>{v.memo}</small>}
              </span>
              <span className={styles.chevron}>›</span>
            </button>
          ))}
        </div>
      )}
      <Button
        variant="secondary"
        onClick={() => {
          setError(null);
          setDraft({ visitDate: today, memo: '' });
        }}
      >
        + 진료일 추가
      </Button>

      {draft && (
        <Sheet title={draft.id ? '진료일 수정' : '진료일 추가'} onClose={() => setDraft(null)}>
          <div className={styles.form}>
            <label className={styles.label}>
              날짜
              <input
                type="date"
                className={f.input}
                value={draft.visitDate}
                onChange={(e) => setDraft({ ...draft, visitDate: e.target.value })}
              />
            </label>
            <label className={styles.label}>
              메모 (선택)
              <input
                className={f.input}
                value={draft.memo}
                maxLength={200}
                placeholder="예: 당화혈색소 검사"
                onChange={(e) => setDraft({ ...draft, memo: e.target.value })}
              />
            </label>
            {error && <p className={f.error}>{error}</p>}
            <div style={{ display: 'flex', gap: 8 }}>
              {draft.id && (
                <button
                  type="button"
                  className={f.delete}
                  style={{
                    flex: '0 0 88px',
                    height: 52,
                    border: 0,
                    borderRadius: 14,
                    background: '#fdecec',
                    color: 'var(--color-high)',
                    fontWeight: 700,
                  }}
                  onClick={() => {
                    setDeleting(visits.data?.find((v) => v.id === draft.id) ?? null);
                    setDraft(null);
                  }}
                >
                  삭제
                </button>
              )}
              <Button
                disabled={save.isPending}
                onClick={() => {
                  const r = VisitInput.safeParse(draft);
                  if (!r.success) return setError(r.error.issues[0]?.message ?? '');
                  save.mutate(draft);
                }}
              >
                저장
              </Button>
            </div>
          </div>
        </Sheet>
      )}
      {deleting && (
        <Dialog
          title={`${formatDateKo(deleting.visitDate)} 진료일을 지울까요?`}
          confirmLabel="삭제"
          danger
          onCancel={() => setDeleting(null)}
          onConfirm={() => {
            remove.mutate(deleting.id);
            setDeleting(null);
          }}
        />
      )}
    </SubPage>
  );
}
