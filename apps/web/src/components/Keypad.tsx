import styles from './Keypad.module.css';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'] as const;

/** 화면에 그린 숫자 패드. 휴대폰 키보드를 띄우지 않아 화면이 가려지지 않는다 */
export function Keypad({
  value,
  onChange,
  maxLength = 3,
}: {
  value: string;
  onChange: (v: string) => void;
  maxLength?: number;
}) {
  const press = (k: (typeof KEYS)[number]) => {
    if (k === 'del') return onChange(value.slice(0, -1));
    if (!k || value.length >= maxLength) return;
    if (value === '' && k === '0') return; // 앞자리 0 없음
    onChange(value + k);
  };
  return (
    <div className={styles.pad}>
      {KEYS.map((k, i) =>
        k === '' ? (
          <span key={i} />
        ) : (
          <button
            key={i}
            type="button"
            className={styles.key}
            onClick={() => press(k)}
            aria-label={k === 'del' ? '지우기' : k}
          >
            {k === 'del' ? '⌫' : k}
          </button>
        ),
      )}
    </div>
  );
}
