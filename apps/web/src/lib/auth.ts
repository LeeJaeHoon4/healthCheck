import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from './api';

export interface Me {
  id: number;
  loginId: string;
  role: 'ADMIN' | 'USER';
  timezone: string;
  /** 체험 계정 (비밀번호·알림 변경 불가, 매일 초기화) */
  isDemo?: boolean;
}

const ME_KEY = ['me'] as const;

/** 로그인 상태. 로그인하지 않았으면 data가 null */
export function useMe() {
  return useQuery({
    queryKey: ME_KEY,
    queryFn: async () => {
      try {
        return (await api<{ user: Me }>('/api/me')).user;
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }
    },
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
}

export function useLogin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { loginId: string; password: string }) =>
      api<{ user: Me }>('/api/auth/login', { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: ({ user }) => qc.setQueryData(ME_KEY, user),
  });
}

/** '데모 체험해보기': 비밀번호 없이 체험 계정으로 로그인 */
export function useDemoLogin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<{ user: Me }>('/api/auth/demo', { method: 'POST' }),
    onSuccess: ({ user }) => qc.setQueryData(ME_KEY, user),
  });
}

export function useLogout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<void>('/api/auth/logout', { method: 'POST' }),
    onSuccess: () => {
      qc.setQueryData(ME_KEY, null);
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'me' });
    },
  });
}
