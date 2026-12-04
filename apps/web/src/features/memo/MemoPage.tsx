import { futureError, NOTE_MAX } from '@hc/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { Dialog } from '../../components/Dialog';
import { Field, FormPage, formStyles as f } from '../../components/FormPage';
import { useToast } from '../../components/Toast';
import { fromInputValue, toInputValue } from '../../lib/datetime';
import { fetchMemo, recordApi, useInvalidateRecords } from '../../lib/records';
import { errorMessage, useDeleteWithUndo } from '../useRecordActions';
import styles from './MemoPage.module.css';

/** 자주 쓰는 태그 */
const PRESET_TAGS = ['컨디션', '운동', '저혈당 증상', '병원', '약'];

interface Initial {
  content: string;
  tags: string[];
  at: string;
}

/** SCR-11 메모 입력 (+ SCR-12 수정 모드) */
export function MemoPage() {
  const params = useParams();
  const editId = params.id ? Number(params.id) : undefined;
  const [openedAt] = useState(() => new Date());
  const existing = useQuery({
    queryKey: ['memos', 'one', editId],
    queryFn: () => fetchMemo(editId!),
    enabled: editId != null,
  });

  if (editId != null && existing.isError) {
    return <p style={{ padding: 40, textAlign: 'center' }}>기록을 찾을 수 없어요.</p>;
  }
  if (editId == null) {
    return <MemoForm initial={{ content: '', tags: [], at: toInputValue(openedAt) }} />;
  }
  if (!existing.data) return null;
  const m = existing.data;
  return (
    <MemoForm
      editId={editId}
      initial={{ content: m.content, tags: m.tags, at: toInputValue(new Date(m.writtenAt)) }}
    />
  );
}

function MemoForm({ initial, editId }: { initial: Initial; editId?: number }) {
  const navigate = useNavigate();
  const toast = useToast();
  const invalidate = useInvalidateRecords();
  const deleteWithUndo = useDeleteWithUndo();

  const [content, setContent] = useState(initial.content);
  const [tags, setTags] = useState<string[]>(initial.tags);
  const [at, setAt] = useState(initial.at);
  const [maxAt] = useState(() => toInputValue(new Date()));
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [saving, setSaving] = useState(false);

  const toggle = (t: string) =>
    setTags((cur) => (cur.includes(t) ? cur.filter((x) => x !== t) : [...cur, t]));

  async function submit() {
    const writtenAt = fromInputValue(at);
    if (!writtenAt) return setError('시각을 확인해 주세요');
    const timeErr = futureError(writtenAt);
    if (timeErr) return setError(timeErr);
    setSaving(true);
    setError(null);
    try {
      await recordApi.saveMemo(
        { content: content.trim(), tags, writtenAt: writtenAt.toISOString() },
        editId,
      );
      await invalidate();
      toast('저장했어요');
      navigate('/', { replace: true });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <FormPage
      title="메모"
      editing={editId != null}
      submitLabel={saving ? '저장 중…' : '저장'}
      submitDisabled={saving || !content.trim()}
      onSubmit={() => void submit()}
      onDelete={editId != null ? () => setConfirmDelete(true) : undefined}
    >
      <Field label="내용">
        <textarea
          className={f.textarea}
          value={content}
          maxLength={NOTE_MAX}
          placeholder="예: 오후에 어지러웠음, 30분 걷기"
          onChange={(e) => setContent(e.target.value)}
          autoFocus={editId == null}
        />
      </Field>

      <Field label="태그 (선택)">
        <div className={styles.tags}>
          {PRESET_TAGS.map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={tags.includes(t)}
              className={`${styles.tag} ${tags.includes(t) ? styles.on : ''}`}
              onClick={() => toggle(t)}
            >
              {t}
            </button>
          ))}
        </div>
      </Field>

      <Field label="시각">
        <input
          type="datetime-local"
          className={f.input}
          value={at}
          max={maxAt}
          onChange={(e) => setAt(e.target.value)}
        />
      </Field>

      {error && (
        <p className={f.error} role="alert">
          {error}
        </p>
      )}

      {confirmDelete && (
        <Dialog
          title="이 메모를 지울까요?"
          confirmLabel="삭제"
          danger
          onCancel={() => setConfirmDelete(false)}
          onConfirm={() => {
            setConfirmDelete(false);
            void deleteWithUndo(async () => {
              await recordApi.remove('memos', editId!);
              return () => recordApi.restore('memos', editId!);
            });
          }}
        />
      )}
    </FormPage>
  );
}
