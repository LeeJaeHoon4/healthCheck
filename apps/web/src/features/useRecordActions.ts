import { useNavigate } from 'react-router';
import { useToast } from '../components/Toast';
import { ApiError } from '../lib/api';
import { useInvalidateRecords } from '../lib/records';

export function errorMessage(e: unknown): string {
  return e instanceof ApiError ? e.message : '잠시 후 다시 시도해 주세요';
}

/**
 * 삭제 → 홈으로 → 5초 동안 '되돌리기' (SCR-12).
 * remove는 지우고, 되돌릴 때 쓸 undo 함수를 돌려준다.
 */
export function useDeleteWithUndo() {
  const navigate = useNavigate();
  const toast = useToast();
  const invalidate = useInvalidateRecords();

  return async (remove: () => Promise<() => Promise<unknown>>, label = '기록을 지웠어요') => {
    try {
      const undo = await remove();
      await invalidate();
      navigate('/', { replace: true });
      toast(label, {
        action: {
          label: '되돌리기',
          onClick: () => {
            undo()
              .then(() => {
                void invalidate();
                toast('되돌렸어요');
              })
              .catch((e) => toast(errorMessage(e)));
          },
        },
      });
    } catch (e) {
      toast(errorMessage(e));
    }
  };
}
