import { Navigate, Outlet, useLocation } from 'react-router';
import { useMe } from '../lib/auth';

/** 로그인하지 않았으면 /login으로 보낸다. 로그인 후 원래 가려던 화면으로 돌아온다 */
export function RequireAuth() {
  const me = useMe();
  const location = useLocation();

  if (me.isPending) return null;
  if (me.isError) {
    return (
      <p style={{ padding: 24, color: 'var(--color-sub)' }}>
        서버에 연결하지 못했어요. 잠시 후 다시 열어 주세요.
      </p>
    );
  }
  if (!me.data)
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return <Outlet />;
}
