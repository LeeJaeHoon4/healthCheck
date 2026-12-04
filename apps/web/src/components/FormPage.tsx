import type { ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { Button } from './Button';
import styles from './FormPage.module.css';

interface Props {
  title: string;
  /** 09:30 흐름 단계 (예: '1/3') */
  step?: string;
  /** 수정 모드면 제목 옆에 '수정' */
  editing?: boolean;
  children: ReactNode;
  submitLabel: string;
  submitDisabled?: boolean;
  onSubmit: () => void;
  /** 수정 모드의 삭제 */
  onDelete?: () => void;
}

/** 입력 화면 공통 틀: 뒤로 가기, 제목, 본문, 아래 고정 저장(·삭제) 버튼 */
export function FormPage({
  title,
  step,
  editing,
  children,
  submitLabel,
  submitDisabled,
  onSubmit,
  onDelete,
}: Props) {
  const navigate = useNavigate();
  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <button
          type="button"
          className={styles.back}
          aria-label="뒤로"
          onClick={() => navigate('/', { replace: true })}
        >
          <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
            <path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="2.2" />
          </svg>
        </button>
        <h1 className={styles.title}>
          {title}
          {editing && <span className={styles.badge}>수정</span>}
        </h1>
        {step && <span className={styles.step}>{step}</span>}
      </header>

      <div className={styles.body}>{children}</div>

      <footer className={styles.footer}>
        {onDelete && (
          <button type="button" className={styles.delete} onClick={onDelete}>
            삭제
          </button>
        )}
        <Button type="button" onClick={onSubmit} disabled={submitDisabled}>
          {submitLabel}
        </Button>
      </footer>
    </main>
  );
}

/** 라벨이 붙은 한 칸 */
export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className={styles.field}>
      <h2 className={styles.label}>{label}</h2>
      {children}
      {hint && <p className={styles.hint}>{hint}</p>}
    </section>
  );
}

export const formStyles = styles;
