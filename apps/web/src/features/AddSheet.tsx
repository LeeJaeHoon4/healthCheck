import { useNavigate } from 'react-router';
import { Sheet } from '../components/Sheet';
import styles from './AddSheet.module.css';

const ITEMS = [
  { to: '/new/glucose', label: '혈당', desc: '측정값 입력', color: 'var(--color-fasting)' },
  { to: '/new/meal', label: '식사', desc: '메뉴 기록', color: 'var(--color-lunch)' },
  { to: '/new/meds', label: '약·인슐린', desc: '투여 체크', color: 'var(--color-ok)' },
  { to: '/new/memo', label: '메모', desc: '컨디션·운동 등', color: 'var(--color-dinner)' },
] as const;

/** SCR-10 '+ 기록' 종류 선택 */
export function AddSheet({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  return (
    <Sheet title="무엇을 기록할까요?" onClose={onClose}>
      <div className={styles.grid}>
        {ITEMS.map((i) => (
          <button key={i.to} type="button" className={styles.item} onClick={() => navigate(i.to)}>
            <span className={styles.dot} style={{ background: i.color }} />
            <strong>{i.label}</strong>
            <span>{i.desc}</span>
          </button>
        ))}
      </div>
    </Sheet>
  );
}
