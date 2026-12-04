import type { ReactNode } from 'react';
import { Link } from 'react-router';
import styles from './Settings.module.css';

export function Group({
  title,
  children,
  extra,
}: {
  title: string;
  children: ReactNode;
  extra?: ReactNode;
}) {
  return (
    <section className={styles.group}>
      <h2 className={styles.groupTitle}>{title}</h2>
      {extra}
      <div className={styles.card}>{children}</div>
    </section>
  );
}

export function Row({
  label,
  hint,
  children,
}: {
  label: ReactNode;
  hint?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className={styles.row}>
      <div className={styles.rowLabel}>
        <span>{label}</span>
        {hint && <small>{hint}</small>}
      </div>
      {children}
    </div>
  );
}

export function LinkRow({ to, label, value }: { to: string; label: string; value?: string }) {
  return (
    <Link to={to} className={`${styles.row} ${styles.link}`}>
      <span className={styles.rowLabel}>
        <span>{label}</span>
      </span>
      {value && <span className={styles.value}>{value}</span>}
      <span className={styles.chevron} aria-hidden="true">
        ›
      </span>
    </Link>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={`${styles.toggle} ${checked ? styles.on : ''}`}
      onClick={() => onChange(!checked)}
    >
      <span />
    </button>
  );
}

export function Stepper({
  value,
  min,
  max,
  step = 1,
  onChange,
  unit,
}: {
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  unit?: string;
}) {
  return (
    <div className={styles.stepper}>
      <button
        type="button"
        aria-label="줄이기"
        disabled={value - step < min}
        onClick={() => onChange(value - step)}
      >
        −
      </button>
      <span>
        {value}
        {unit && <small>{unit}</small>}
      </span>
      <button
        type="button"
        aria-label="늘리기"
        disabled={value + step > max}
        onClick={() => onChange(value + step)}
      >
        +
      </button>
    </div>
  );
}

/** 10분 단위 시각 선택 */
const TIMES = Array.from({ length: 144 }, (_, i) => {
  const h = String(Math.floor(i / 6)).padStart(2, '0');
  return `${h}:${String((i % 6) * 10).padStart(2, '0')}`;
});

export function TimeSelect({
  value,
  onChange,
  disabled,
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <select
      className={styles.time}
      value={value}
      disabled={disabled}
      aria-label={label}
      onChange={(e) => onChange(e.target.value)}
    >
      {TIMES.map((t) => (
        <option key={t} value={t}>
          {t}
        </option>
      ))}
    </select>
  );
}

export function SubPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className={styles.sub}>
      <header className={styles.subHeader}>
        <Link to="/settings" className={styles.back} aria-label="설정으로">
          <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
            <path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="2.2" />
          </svg>
        </Link>
        <h1>{title}</h1>
      </header>
      {children}
    </main>
  );
}
