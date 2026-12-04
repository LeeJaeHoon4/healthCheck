import { AdminUserInput } from '@hc/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Navigate } from 'react-router';
import { Button } from '../../components/Button';
import { Chips } from '../../components/Chips';
import { formStyles as f } from '../../components/FormPage';
import { Sheet } from '../../components/Sheet';
import { useToast } from '../../components/Toast';
import { api } from '../../lib/api';
import { useMe } from '../../lib/auth';
import { errorMessage } from '../useRecordActions';
import { SubPage, Toggle } from './parts';
import styles from './Settings.module.css';

interface AdminUser {
  id: number;
  loginId: string;
  role: 'ADMIN' | 'USER';
  active: boolean;
}

/** 사용자 관리 (관리자만). 계정 추가와 끄기만 하고, 다른 사람의 기록은 볼 수 없다 */
export function UsersPage() {
  const me = useMe();
  const qc = useQueryClient();
  const toast = useToast();
  const users = useQuery({
    queryKey: ['admin-users'],
    queryFn: () => api<{ users: AdminUser[] }>('/api/admin/users'),
    select: (d) => d.users,
    enabled: me.data?.role === 'ADMIN',
  });
  const [adding, setAdding] = useState(false);
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'USER' | 'ADMIN'>('USER');
  const [error, setError] = useState<string | null>(null);

  const create = useMutation({
    mutationFn: () =>
      api('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify({ loginId: loginId.trim(), password, role }),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin-users'] });
      toast(`${loginId.trim()} 계정을 만들었어요`);
      setAdding(false);
    },
    onError: (e) => setError(errorMessage(e)),
  });
  const setActive = useMutation({
    mutationFn: ({ id, active }: { id: number; active: boolean }) =>
      api(`/api/admin/users/${id}`, { method: 'PATCH', body: JSON.stringify({ active }) }),
    onSettled: () => qc.invalidateQueries({ queryKey: ['admin-users'] }),
    onError: (e) => toast(errorMessage(e)),
  });

  if (me.data && me.data.role !== 'ADMIN') return <Navigate to="/settings" replace />;

  return (
    <SubPage title="사용자 관리">
      <div className={styles.card}>
        {users.data?.map((u) => (
          <div key={u.id} className={styles.row}>
            <span className={styles.rowLabel}>
              <span>
                {u.loginId}
                {u.role === 'ADMIN' && <span className={styles.badge}>관리자</span>}
              </span>
              <small>{u.active ? '사용 중' : '꺼짐 (로그인 불가)'}</small>
            </span>
            {u.id !== me.data?.id && (
              <Toggle
                label={`${u.loginId} 사용`}
                checked={u.active}
                onChange={(active) => setActive.mutate({ id: u.id, active })}
              />
            )}
          </div>
        ))}
      </div>
      <Button
        variant="secondary"
        onClick={() => {
          setLoginId('');
          setPassword('');
          setRole('USER');
          setError(null);
          setAdding(true);
        }}
      >
        + 사용자 추가
      </Button>
      <p className={styles.footerNote}>
        관리자도 다른 사람의 건강 기록은 볼 수 없어요. 계정을 끄면 바로 로그아웃돼요.
      </p>

      {adding && (
        <Sheet title="사용자 추가" onClose={() => setAdding(false)}>
          <div className={styles.form}>
            <label className={styles.label}>
              아이디 (영문·숫자)
              <input
                className={f.input}
                autoCapitalize="none"
                autoComplete="off"
                value={loginId}
                onChange={(e) => setLoginId(e.target.value)}
              />
            </label>
            <label className={styles.label}>
              처음 비밀번호 (8자 이상, 사용자에게 전해 주세요)
              <input
                className={f.input}
                type="text"
                autoComplete="off"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            <div className={styles.label}>
              권한
              <Chips
                label="권한"
                options={[
                  { value: 'USER', label: '일반' },
                  { value: 'ADMIN', label: '관리자' },
                ]}
                value={role}
                onChange={setRole}
              />
            </div>
            {error && <p className={f.error}>{error}</p>}
            <Button
              disabled={create.isPending || !loginId.trim() || !password}
              onClick={() => {
                const r = AdminUserInput.safeParse({ loginId, password, role });
                if (!r.success) return setError(r.error.issues[0]?.message ?? '');
                setError(null);
                create.mutate();
              }}
            >
              만들기
            </Button>
          </div>
        </Sheet>
      )}
    </SubPage>
  );
}
