import { Button } from '../components/Button';
import { useLogout, useMe } from '../lib/auth';
import styles from './HomePage.module.css';

/** SCR-01 홈 — M3에서 타임라인으로 채운다. 지금은 로그인 확인용 */
export function HomePage() {
  const me = useMe();
  const logout = useLogout();

  return (
    <main className={styles.page}>
      <h1 className={styles.title}>안녕하세요, {me.data?.loginId}님</h1>
      <p className={styles.sub}>
        로그인됐어요. 기록 화면은 다음 단계(M2~M3)에서 이 자리에 들어옵니다.
      </p>
      <Button variant="secondary" onClick={() => logout.mutate()} disabled={logout.isPending}>
        로그아웃
      </Button>
    </main>
  );
}
