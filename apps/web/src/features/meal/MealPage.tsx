import { defaultMealType, futureError, MEAL_TYPE_LABEL, type MealType, MENU_MAX } from '@hc/shared';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { Chips } from '../../components/Chips';
import { Dialog } from '../../components/Dialog';
import { Field, FormPage, formStyles as f } from '../../components/FormPage';
import { useToast } from '../../components/Toast';
import { ApiError } from '../../lib/api';
import { fromInputValue, hm, toInputValue } from '../../lib/datetime';
import {
  fetchMeal,
  recordApi,
  type SaveMealResult,
  useInvalidateRecords,
  useToday,
} from '../../lib/records';
import { errorMessage, useDeleteWithUndo } from '../useRecordActions';

const TYPE_OPTIONS = (['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK'] as const).map((v) => ({
  value: v,
  label: MEAL_TYPE_LABEL[v],
}));
const TWO_HOURS = 2 * 60 * 60 * 1000;

type DialogState =
  | null
  | { kind: 'dup'; message: string; existingId?: number }
  | { kind: 'postNow'; mealId: number }
  | { kind: 'delete' };

interface Initial {
  type: MealType;
  at: string;
  menu: string;
  wasSkipped: boolean;
}

/** SCR-04 식사 입력 (+ SCR-12 수정 모드) */
export function MealPage() {
  const { timeZone } = useToday();
  const params = useParams();
  const editId = params.id ? Number(params.id) : undefined;
  const [search] = useSearchParams();
  const [openedAt] = useState(() => new Date());

  const existing = useQuery({
    queryKey: ['meals', 'one', editId],
    queryFn: () => fetchMeal(editId!),
    enabled: editId != null,
  });

  const initial = useMemo<Initial | null>(() => {
    if (editId != null) {
      const m = existing.data;
      if (!m) return null;
      return {
        type: m.type,
        at: toInputValue(new Date(m.eatenAt)),
        menu: m.menu,
        wasSkipped: m.skipped,
      };
    }
    const q = search.get('type') as MealType | null;
    return {
      type: q && q in MEAL_TYPE_LABEL ? q : defaultMealType(openedAt, timeZone),
      at: toInputValue(openedAt),
      menu: '',
      wasSkipped: false,
    };
  }, [editId, existing.data, search, timeZone, openedAt]);

  if (editId != null && existing.isError) {
    return <p style={{ padding: 40, textAlign: 'center' }}>기록을 찾을 수 없어요.</p>;
  }
  if (!initial) return null;
  return <MealForm initial={initial} editId={editId} flow={search.get('flow') === 'morning'} />;
}

function MealForm({ initial, editId, flow }: { initial: Initial; editId?: number; flow: boolean }) {
  const navigate = useNavigate();
  const toast = useToast();
  const invalidate = useInvalidateRecords();
  const deleteWithUndo = useDeleteWithUndo();

  const [type, setType] = useState<MealType>(initial.type);
  const [at, setAt] = useState(initial.at);
  const [menu, setMenu] = useState(initial.menu);
  const wasSkipped = initial.wasSkipped;
  const [now] = useState(() => Date.now());
  const [maxAt] = useState(() => toInputValue(new Date()));
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [saving, setSaving] = useState(false);

  const eatenAt = fromInputValue(at);
  const notifyAt = eatenAt ? new Date(eatenAt.getTime() + TWO_HOURS) : null;
  const isDinner = type === 'DINNER';
  // 수정 모드에서 '안 먹음' 기록에 메뉴를 적지 않았으면 계속 '안 먹음'
  const skipped = wasSkipped && isDinner && !menu.trim();

  function done(res: SaveMealResult) {
    if (res.askPostNow) {
      setDialog({ kind: 'postNow', mealId: res.meal.id });
      return;
    }
    if (res.notifyAt) toast(`${hm(res.notifyAt)}에 식후 2시간 혈당 알림을 보낼게요`);
    else toast(res.meal.skipped ? "저녁 '안 먹음'으로 기록했어요" : '저장했어요');
    navigate('/', { replace: true });
  }

  async function submit(opts: { skip?: boolean } = {}) {
    const when = opts.skip ? new Date() : eatenAt;
    if (!when) return setError('식사 시각을 확인해 주세요');
    const timeErr = futureError(when);
    if (timeErr) return setError(timeErr);
    setSaving(true);
    setError(null);
    try {
      const res = await recordApi.saveMeal(
        opts.skip
          ? { type: 'DINNER', eatenAt: when.toISOString(), skipped: true }
          : { type, eatenAt: when.toISOString(), menu: menu.trim(), skipped },
        editId,
      );
      await invalidate();
      done(res);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'DUPLICATE_MEAL') {
        setDialog({
          kind: 'dup',
          message: e.message,
          existingId: e.data.existingId as number | undefined,
        });
      } else {
        setError(errorMessage(e));
      }
    } finally {
      setSaving(false);
    }
  }

  const onDelete = () =>
    deleteWithUndo(async () => {
      await recordApi.remove('meals', editId!);
      return () => recordApi.restore('meals', editId!);
    });

  return (
    <FormPage
      title="식사 입력"
      step={flow ? '3/3' : undefined}
      editing={editId != null}
      submitLabel={saving ? '저장 중…' : '저장'}
      submitDisabled={saving || (!skipped && !menu.trim())}
      onSubmit={() => void submit()}
      onDelete={editId != null ? () => setDialog({ kind: 'delete' }) : undefined}
    >
      <Field label="식사 구분">
        <Chips label="식사 구분" options={TYPE_OPTIONS} value={type} onChange={setType} />
      </Field>

      <Field label="식사 시각">
        <input
          type="datetime-local"
          className={f.input}
          value={at}
          max={maxAt}
          onChange={(e) => setAt(e.target.value)}
        />
      </Field>

      <Field label="메뉴">
        <textarea
          className={f.textarea}
          value={menu}
          maxLength={MENU_MAX}
          placeholder={
            skipped
              ? "'안 먹음'으로 기록돼 있어요. 메뉴를 적으면 먹은 것으로 바뀌어요"
              : '예: 현미밥, 된장국, 계란말이'
          }
          onChange={(e) => setMenu(e.target.value)}
        />
      </Field>

      {isDinner && !skipped && notifyAt && (
        <p className={f.info}>
          {notifyAt.getTime() > now
            ? `${hm(notifyAt)}에 식후 2시간 혈당 알림을 보내요`
            : '식사 후 2시간이 지났어요. 저장하면 바로 혈당을 기록할 수 있어요'}
        </p>
      )}

      {error && (
        <p className={f.error} role="alert">
          {error}
        </p>
      )}

      {isDinner && editId == null && (
        <button type="button" className={f.linkButton} onClick={() => void submit({ skip: true })}>
          오늘 저녁 안 먹음
        </button>
      )}

      {dialog?.kind === 'dup' && (
        <Dialog
          title={dialog.message}
          confirmLabel="기록 수정하기"
          cancelLabel="닫기"
          onCancel={() => setDialog(null)}
          onConfirm={() =>
            dialog.existingId
              ? navigate(`/edit/meal/${dialog.existingId}`, { replace: true })
              : setDialog(null)
          }
        >
          같은 끼니는 하루에 한 번만 기록할 수 있어요.
        </Dialog>
      )}
      {dialog?.kind === 'postNow' && (
        <Dialog
          title="저녁 식후 혈당을 지금 기록할까요?"
          confirmLabel="지금 기록"
          cancelLabel="나중에"
          onCancel={() => navigate('/', { replace: true })}
          onConfirm={() =>
            navigate(`/new/glucose?slot=DINNER_POST&meal=${dialog.mealId}`, { replace: true })
          }
        >
          식사 후 2시간이 이미 지나서 알림은 보내지 않아요.
        </Dialog>
      )}
      {dialog?.kind === 'delete' && (
        <Dialog
          title="이 식사 기록을 지울까요?"
          confirmLabel="삭제"
          danger
          onCancel={() => setDialog(null)}
          onConfirm={() => {
            setDialog(null);
            void onDelete();
          }}
        >
          이 식사와 연결된 혈당 기록은 남고, 연결만 풀려요.
          {isDinner && ' 예약된 식후 알림은 취소돼요.'}
        </Dialog>
      )}
    </FormPage>
  );
}
