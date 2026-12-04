import { useQuery } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { Button } from '../components/Button';
import { TextField } from '../components/TextField';
import { api, ApiError } from '../lib/api';
import { useLogin, useMe } from '../lib/auth';
import styles from './LoginPage.module.css';

/** SCR-08 로그인 */
export function LoginPage() {
  const me = useMe();
  const login = useLogin();
  const navigate = useNavigate();
  const location = useLocation();
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const demo = useQuery({
    queryKey: ['demo'],
    queryFn: () => api<{ enabled: boolean; loginId?: string; password?: string }>('/api/demo'),
    staleTime: Infinity,
    retry: false,
  });

  const from = (location.state as { from?: string } | null)?.from ?? '/';
  if (me.data) return <Navigate to={from} replace />;

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    login.mutate(
      { loginId: loginId.trim(), password },
      { onSuccess: () => navigate(from, { replace: true }) },
    );
  };

  const error =
    login.error instanceof ApiError
      ? login.error.message
      : login.error
        ? '잠시 후 다시 시도해 주세요'
        : null;

  return (
    <main className={styles.page}>
      <form className={styles.form} onSubmit={onSubmit}>
        <div className={styles.head}>
          <svg className={styles.logo} viewBox="0 0 64 64" aria-hidden="true">
            <rect width="64" height="64" rx="18" fill="#2F6BFF" />
            <path d="M32 14c-7 9-13 16-13 23a13 13 0 0 0 26 0c0-7-6-14-13-23z" fill="#fff" />
          </svg>
          <h1 className={styles.title}>혈당·식단 기록</h1>
          <p className={styles.sub}>진료 때 보여 줄 기록을 매일 남겨요</p>
        </div>

        <TextField
          label="아이디"
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          value={loginId}
          onChange={(e) => setLoginId(e.target.value)}
        />
        <TextField
          label="비밀번호"
          name="password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />

        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : (
          <p className={styles.note}>계정은 관리자가 만들어 드려요. 가입 화면은 없어요.</p>
        )}

        <div className={styles.footer}>
          <Button type="submit" disabled={!loginId.trim() || !password || login.isPending}>
            {login.isPending ? '확인 중…' : '로그인'}
          </Button>
          {demo.data?.enabled && (
            <Button
              type="button"
              variant="secondary"
              className={styles.demo}
              disabled={login.isPending}
              onClick={() =>
                login.mutate(
                  { loginId: demo.data.loginId!, password: demo.data.password! },
                  { onSuccess: () => navigate('/', { replace: true }) },
                )
              }
            >
              체험 계정으로 둘러보기
            </Button>
          )}
        </div>
      </form>
    </main>
  );
}
