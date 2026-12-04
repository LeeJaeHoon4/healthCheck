import { Link } from 'react-router';
import styles from './RecordRow.module.css';

interface Props {
  to: string;
  time: string;
  /** 점 색: 혈당 파랑·고혈당 빨강·식사 주황·약 초록·메모 보라, 미완료는 빈 점 */
  dot: 'glucose' | 'high' | 'meal' | 'med' | 'memo' | 'empty';
  title: string;
  sub?: string;
  value?: { text: string; tone: 'HIGH' | 'LOW' | 'OK' };
  /** 미완료 항목 표시 */
  status?: { text: string; tone: 'missed' | 'upcoming' | 'na' };
  muted?: boolean;
}

/** Figma 'RecordRow' — 시각, 종류 점, 제목·부가 정보, 값 */
export function RecordRow({ to, time, dot, title, sub, value, status, muted }: Props) {
  const body = (
    <>
      <span className={styles.time}>{time}</span>
      <span className={`${styles.dot} ${styles[dot]}`} />
      <span className={styles.text}>
        <strong>{title}</strong>
        {sub && <span>{sub}</span>}
      </span>
      {value && <span className={`${styles.value} ${styles[value.tone]}`}>{value.text}</span>}
      {status && <span className={`${styles.status} ${styles[status.tone]}`}>{status.text}</span>}
    </>
  );
  if (status?.tone === 'na') {
    return <div className={`${styles.row} ${styles.muted}`}>{body}</div>;
  }
  return (
    <Link to={to} className={`${styles.row} ${muted ? styles.muted : ''}`}>
      {body}
    </Link>
  );
}
