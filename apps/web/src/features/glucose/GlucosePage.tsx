import {
  autoSlot,
  GLUCOSE_SLOT_LABEL,
  type GlucoseSlot,
  MEAL_TYPE_LABEL,
  mealTypeForSlot,
  measuredAtError,
  needsRangeConfirm,
} from '@hc/shared';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { Chips } from '../../components/Chips';
import { Dialog } from '../../components/Dialog';
import { Field, FormPage, formStyles as f } from '../../components/FormPage';
import { Keypad } from '../../components/Keypad';
import { useToast } from '../../components/Toast';
import { ApiError } from '../../lib/api';
import { fromInputValue, hm, toInputValue } from '../../lib/datetime';
import {
  fetchReading,
  type Meal,
  recordApi,
  useInvalidateRecords,
  useMeals,
  useReadings,
  useRecentRange,
} from '../../lib/records';
import { errorMessage, useDeleteWithUndo } from '../useRecordActions';
import styles from './GlucosePage.module.css';

const SLOT_OPTIONS = (['FASTING', 'LUNCH_POST', 'DINNER_POST', 'OTHER'] as const).map((v) => ({
  value: v,
  label: GLUCOSE_SLOT_LABEL[v],
}));

type DialogState = null | { kind: 'range' } | { kind: 'dup'; message: string } | { kind: 'delete' };

interface Initial {
  value: string;
  slot: GlucoseSlot;
  mealId: number | null;
  at: string;
  memo: string;
}

/** SCR-02 혈당 입력 (+ SCR-02b 범위 밖 확인, SCR-12 수정 모드) */
export function GlucosePage() {
  const params = useParams();
  const editId = params.id ? Number(params.id) : undefined;
  const [search] = useSearchParams();
  const [openedAt] = useState(() => new Date());

  const { from, to, today, timeZone } = useRecentRange();
  const meals = useMeals(from, to);
  const todayReadings = useReadings(today, today);
  const existing = useQuery({
    queryKey: ['glucose', 'one', editId],
    queryFn: () => fetchReading(editId!),
    enabled: editId != null,
  });

  // 처음 값: 수정이면 기존 값, 새 기록이면 측정 시점 자동 선택
  const initial = useMemo<Initial | null>(() => {
    if (editId != null) {
      const r = existing.data;
      if (!r) return null;
      return {
        value: String(r.value),
        slot: r.slot,
        mealId: r.mealId,
        at: toInputValue(new Date(r.measuredAt)),
        memo: r.memo ?? '',
      };
    }
    if (!meals.data || !todayReadings.data) return null;
    const notiSlot = search.get('slot') as GlucoseSlot | null;
    const notiMeal = search.get('meal');
    const picked = autoSlot({
      now: openedAt,
      timeZone,
      meals: meals.data.map((m) => ({ ...m, eatenAt: new Date(m.eatenAt) })),
      hasFastingToday: todayReadings.data.some((r) => r.slot === 'FASTING'),
      fromNotification:
        notiSlot && notiSlot in GLUCOSE_SLOT_LABEL
          ? { slot: notiSlot, mealId: notiMeal ? Number(notiMeal) : null }
          : undefined,
    });
    return { value: '', ...picked, at: toInputValue(openedAt), memo: '' };
  }, [editId, existing.data, meals.data, todayReadings.data, search, timeZone, openedAt]);

  if (editId != null && existing.isError) {
    return <p className={styles.missing}>기록을 찾을 수 없어요.</p>;
  }
  if (!initial) return null;
  return (
    <GlucoseForm
      initial={initial}
      editId={editId}
      flow={search.get('flow') === 'morning'}
      meals={meals.data ?? []}
    />
  );
}

function GlucoseForm({
  initial,
  editId,
  flow,
  meals,
}: {
  initial: Initial;
  editId?: number;
  flow: boolean;
  meals: Meal[];
}) {
  const navigate = useNavigate();
  const toast = useToast();
  const invalidate = useInvalidateRecords();
  const deleteWithUndo = useDeleteWithUndo();

  const [value, setValue] = useState(initial.value);
  const [slot, setSlot] = useState<GlucoseSlot>(initial.slot);
  const [mealId, setMealId] = useState<number | null>(initial.mealId);
  const [at, setAt] = useState(initial.at);
  const [memo, setMemo] = useState(initial.memo);
  const [maxAt] = useState(() => toInputValue(new Date()));
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [saving, setSaving] = useState(false);

  /** 지금 시점에 연결할 수 있는 식사 (최근 것 먼저) */
  const mealOptions = useMemo(() => {
    const type = mealTypeForSlot(slot);
    if (!type) return [];
    return meals
      .filter((m) => m.type === type && !m.skipped)
      .sort((a, b) => b.eatenAt.localeCompare(a.eatenAt));
  }, [slot, meals]);

  const changeSlot = (s: GlucoseSlot) => {
    setSlot(s);
    const type = mealTypeForSlot(s);
    const latest = type ? meals.filter((m) => m.type === type && !m.skipped).at(-1) : null;
    setMealId(latest?.id ?? null);
  };

  const num = Number(value);

  async function submit(allowDuplicate = false) {
    const measuredAt = fromInputValue(at);
    if (!measuredAt) return setError('측정 시각을 확인해 주세요');
    const timeErr = measuredAtError(measuredAt);
    if (timeErr) return setError(timeErr);
    setSaving(true);
    setError(null);
    try {
      const res = await recordApi.saveGlucose(
        {
          value: num,
          slot,
          measuredAt: measuredAt.toISOString(),
          mealId: mealTypeForSlot(slot) ? mealId : null,
          memo: memo.trim() || null,
          allowDuplicate,
        },
        editId,
      );
      await invalidate();
      if (res.judgement === 'HIGH') toast(`${num} mg/dL · 목표보다 높아요`, { tone: 'high' });
      else if (res.judgement === 'LOW')
        toast(`${num} mg/dL · 저혈당 기준보다 낮아요`, { tone: 'low' });
      else toast('저장했어요');
      navigate(flow ? '/new/meds?slot=MORNING&flow=morning' : '/', { replace: true });
    } catch (e) {
      if (e instanceof ApiError && e.code === 'DUPLICATE_SLOT') {
        setDialog({ kind: 'dup', message: e.message });
      } else {
        setError(errorMessage(e));
      }
    } finally {
      setSaving(false);
    }
  }

  const onSave = () => {
    if (needsRangeConfirm(num)) setDialog({ kind: 'range' });
    else void submit();
  };

  const onDelete = () =>
    deleteWithUndo(async () => {
      await recordApi.remove('glucose', editId!);
      return () => recordApi.restore('glucose', editId!);
    });

  return (
    <FormPage
      title="혈당 입력"
      step={flow ? '1/3' : undefined}
      editing={editId != null}
      submitLabel={saving ? '저장 중…' : flow ? '저장하고 다음' : '저장'}
      submitDisabled={!value || saving}
      onSubmit={onSave}
      onDelete={editId != null ? () => setDialog({ kind: 'delete' }) : undefined}
    >
      <div className={styles.display} aria-live="polite">
        <span className={value ? styles.value : styles.placeholder}>{value || '0'}</span>
        <span className={styles.unit}>mg/dL</span>
      </div>

      <Field label="측정 시점">
        <Chips label="측정 시점" options={SLOT_OPTIONS} value={slot} onChange={changeSlot} />
      </Field>

      {mealTypeForSlot(slot) && (
        <Field label="연결된 식사">
          <select
            className={f.select}
            value={mealId ?? ''}
            onChange={(e) => setMealId(e.target.value ? Number(e.target.value) : null)}
          >
            <option value="">연결 안 함</option>
            {mealOptions.map((m) => (
              <option key={m.id} value={m.id}>
                {MEAL_TYPE_LABEL[m.type]} {hm(m.eatenAt)} · {m.menu}
              </option>
            ))}
          </select>
        </Field>
      )}

      <Keypad value={value} onChange={setValue} />

      <Field label="측정 시각">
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
          placeholder="예: 운동 후"
          onChange={(e) => setMemo(e.target.value)}
        />
      </Field>

      {error && (
        <p className={f.error} role="alert">
          {error}
        </p>
      )}

      {dialog?.kind === 'range' && (
        <Dialog
          title="입력한 값이 맞나요?"
          confirmLabel="맞아요, 저장"
          cancelLabel="다시 입력"
          onCancel={() => setDialog(null)}
          onConfirm={() => {
            setDialog(null);
            void submit();
          }}
        >
          <strong className={styles.dialogValue}>{num} mg/dL</strong>
          <br />
          보통 측정 범위(20~600)를 벗어난 값이에요.
        </Dialog>
      )}
      {dialog?.kind === 'dup' && (
        <Dialog
          title={dialog.message}
          confirmLabel="추가로 저장"
          onCancel={() => setDialog(null)}
          onConfirm={() => {
            setDialog(null);
            void submit(true);
          }}
        />
      )}
      {dialog?.kind === 'delete' && (
        <Dialog
          title="이 혈당 기록을 지울까요?"
          confirmLabel="삭제"
          danger
          onCancel={() => setDialog(null)}
          onConfirm={() => {
            setDialog(null);
            void onDelete();
          }}
        />
      )}
    </FormPage>
  );
}
