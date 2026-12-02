import { DEFAULT_TARGETS } from '@hc/shared';
import { useEffect, useState } from 'react';
import styles from './App.module.css';

type Health = 'checking' | 'ok' | 'down';

/** M0 확인용 화면. M1에서 로그인(SCR-08)으로 바뀐다 */
export function App() {
  const [health, setHealth] = useState<Health>('checking');

  useEffect(() => {
    fetch('/healthz')
      .then((r) => setHealth(r.ok ? 'ok' : 'down'))
      .catch(() => setHealth('down'));
  }, []);

  return (
    <main className={styles.page}>
      <h1 className={styles.title}>혈당·식단 기록</h1>
      <p className={styles.sub}>
        목표 공복 {DEFAULT_TARGETS.fasting} · 식후 {DEFAULT_TARGETS.post} mg/dL
      </p>
      <p className={styles.status} data-state={health}>
        서버 상태: {health === 'checking' ? '확인 중' : health === 'ok' ? '정상' : '연결 안 됨'}
      </p>
    </main>
  );
}
