import { createContext, type ReactNode, useCallback, useContext, useRef, useState } from 'react';
import styles from './Toast.module.css';

interface ToastItem {
  id: number;
  message: string;
  tone: 'default' | 'high' | 'low';
  action?: { label: string; onClick: () => void };
}

type Show = (
  message: string,
  opts?: { tone?: ToastItem['tone']; action?: ToastItem['action']; durationMs?: number },
) => void;

const ToastContext = createContext<Show>(() => {});

/** 화면 아래 짧은 알림. 삭제 후 5초 '되돌리기'에도 쓴다 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [item, setItem] = useState<ToastItem | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const seq = useRef(0);

  const show = useCallback<Show>((message, opts = {}) => {
    clearTimeout(timer.current);
    const id = ++seq.current;
    setItem({ id, message, tone: opts.tone ?? 'default', action: opts.action });
    timer.current = setTimeout(
      () => setItem((cur) => (cur?.id === id ? null : cur)),
      opts.durationMs ?? (opts.action ? 5000 : 3000),
    );
  }, []);

  return (
    <ToastContext.Provider value={show}>
      {children}
      {item && (
        <div className={`${styles.toast} ${styles[item.tone]}`} role="status" key={item.id}>
          <span>{item.message}</span>
          {item.action && (
            <button
              type="button"
              className={styles.action}
              onClick={() => {
                item.action!.onClick();
                setItem(null);
              }}
            >
              {item.action.label}
            </button>
          )}
        </div>
      )}
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);
