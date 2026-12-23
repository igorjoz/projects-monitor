import type { SessionInfo } from '@shared/schemas/auth';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, setCsrfToken } from '@/lib/api';
import { qk } from '@/lib/query';

async function fetchSession(): Promise<SessionInfo> {
  const s = await api.get<SessionInfo>('/api/auth/session');
  setCsrfToken(s.authenticated ? s.csrfToken : null);
  return s;
}

export function useSession() {
  return useQuery({ queryKey: qk.session, queryFn: fetchSession, staleTime: 60_000 });
}

export function useLogin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { username: string; password: string }) =>
      api.post<{ user: { username: string }; csrfToken: string }>('/api/auth/login', body),
    onSuccess: (r) => {
      setCsrfToken(r.csrfToken);
      qc.setQueryData<SessionInfo>(qk.session, { authenticated: true, user: r.user, csrfToken: r.csrfToken });
    },
  });
}

export function useLogout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post('/api/auth/logout'),
    onSettled: () => {
      setCsrfToken(null);
      qc.clear();
      qc.setQueryData<SessionInfo>(qk.session, { authenticated: false });
    },
  });
}
