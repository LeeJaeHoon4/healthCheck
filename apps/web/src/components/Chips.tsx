import styles from './Chips.module.css';

interface Props<T extends string> {
  label?: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}

/** Figma 'Chip' — 하나만 고르는 선택 */
export function Chips<T extends string>({ label, options, value, onChange }: Props<T>) {
  return (
    <div className={styles.wrap} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          className={`${styles.chip} ${o.value === value ? styles.on : ''}`}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
