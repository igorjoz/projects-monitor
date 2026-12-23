import type { LogoMode, Range } from '@shared/constants';
import { GITHUB_ERROR_KIND_LABELS } from '@shared/constants';
import type {
  AdminProjectDto,
  CheckDto,
  GithubDto,
  GithubRepoOptionDto,
  GithubStatusDto,
  ManualCheckResultDto,
  MonitorStateDto,
  OverviewDto,
  Paginated,
  ResponseSeriesDto,
  SystemDto,
  TechnologyDto,
  UptimeDto,
} from '@shared/types';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api, errorMessage } from '@/lib/api';
import { ADMIN_POLL_MS, qk } from '@/lib/query';
import { bumpNow } from '@/lib/use-now';

export const useOverview = () =>
  useQuery({
    queryKey: qk.overview,
    queryFn: () => api.get<OverviewDto>('/api/admin/overview'),
    refetchInterval: ADMIN_POLL_MS,
  });

export const useProjects = (includeArchived: boolean) =>
  useQuery({
    queryKey: qk.projects({ includeArchived }),
    queryFn: () =>
      api
        .get<{ items: AdminProjectDto[] }>(`/api/admin/projects?includeArchived=${includeArchived}`)
        .then((r) => r.items),
    refetchInterval: ADMIN_POLL_MS,
  });

export const useProject = (id: number, enabled = true) =>
  useQuery({
    queryKey: qk.project(id),
    queryFn: () => api.get<AdminProjectDto>(`/api/admin/projects/${id}`),
    refetchInterval: ADMIN_POLL_MS,
    enabled,
  });

export const useUptime = (id: number, range: Range, enabled = true) =>
  useQuery({
    queryKey: qk.uptime(id, range),
    queryFn: () => api.get<UptimeDto>(`/api/admin/projects/${id}/uptime?range=${range}`),
    refetchInterval: ADMIN_POLL_MS * 2,
    // Keep the previous range on screen (faded) while the next one loads (DESIGN §11).
    placeholderData: keepPreviousData,
    enabled,
  });

export const useResponseTimes = (id: number, range: Range) =>
  useQuery({
    queryKey: qk.responseTimes(id, range),
    queryFn: () => api.get<ResponseSeriesDto>(`/api/admin/projects/${id}/response-times?range=${range}`),
    refetchInterval: ADMIN_POLL_MS * 2,
    placeholderData: keepPreviousData,
  });

/** The latest checks, oldest first, for the response sparkline. Shares the checks key prefix. */
export const useRecentChecks = (id: number, enabled = true) =>
  useQuery({
    queryKey: [...qk.checks(id), 'recent'] as const,
    queryFn: () =>
      api
        .get<Paginated<CheckDto>>(`/api/admin/projects/${id}/checks?limit=30`)
        .then((r) => r.items.slice().reverse()),
    refetchInterval: ADMIN_POLL_MS,
    enabled,
  });

export const useTechnologies = () =>
  useQuery({
    queryKey: qk.technologies,
    queryFn: () => api.get<{ items: TechnologyDto[] }>('/api/admin/technologies').then((r) => r.items),
    staleTime: 60_000,
  });

export const useSystem = () =>
  useQuery({
    queryKey: qk.system,
    queryFn: () => api.get<SystemDto>('/api/admin/system'),
    refetchInterval: ADMIN_POLL_MS,
  });

/** Writes a fresh monitor state into every cached copy of the project. */
function useApplyMonitor() {
  const qc = useQueryClient();
  return (id: number, monitor: MonitorStateDto) => {
    qc.setQueryData<AdminProjectDto>(qk.project(id), (p) => (p ? { ...p, monitor } : p));
    qc.setQueriesData<AdminProjectDto[]>({ queryKey: qk.projectsAll }, (list) =>
      Array.isArray(list) ? list.map((p) => (p.id === id ? { ...p, monitor } : p)) : list,
    );
    bumpNow();
    void qc.invalidateQueries({ queryKey: qk.overview });
    void qc.invalidateQueries({ queryKey: qk.checks(id) });
    void qc.invalidateQueries({ queryKey: qk.incidentsAll });
  };
}

export function useCheckNow() {
  const apply = useApplyMonitor();
  return useMutation({
    mutationFn: (id: number) => api.post<ManualCheckResultDto>(`/api/admin/projects/${id}/check`),
    onSuccess: (r, id) => {
      apply(id, r.monitor);
      const c = r.check;
      if (c.outcome === 'fail') toast.error('Check failed', { description: c.errorDetail ?? undefined });
      else
        toast.success(`Check ${c.outcome === 'slow' ? 'slow' : 'OK'}`, {
          description: `${c.httpStatus ?? ''} · ${c.responseMs ?? '—'} ms`,
        });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
}

export function usePauseResume() {
  const apply = useApplyMonitor();
  return useMutation({
    mutationFn: ({ id, action }: { id: number; action: 'pause' | 'resume' }) =>
      api.post<{ monitor: MonitorStateDto }>(`/api/admin/projects/${id}/monitoring/${action}`),
    onSuccess: (r, { id, action }) => {
      apply(id, r.monitor);
      toast.success(action === 'pause' ? 'Monitoring paused' : 'Monitoring resumed');
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
}

export function useInvalidateProject() {
  const qc = useQueryClient();
  return (id?: number) => {
    void qc.invalidateQueries({ queryKey: qk.projectsAll });
    void qc.invalidateQueries({ queryKey: qk.overview });
    if (id !== undefined) void qc.invalidateQueries({ queryKey: qk.project(id) });
  };
}

export const useGithubStatus = (enabled = true) =>
  useQuery({
    queryKey: qk.githubStatus,
    queryFn: () => api.get<GithubStatusDto>('/api/admin/github/status'),
    staleTime: 60_000,
    enabled,
  });

/** Repos accessible to the token, for the picker. The server caches them for 5 min. */
export const useGithubRepos = (enabled: boolean) =>
  useQuery({
    queryKey: qk.githubRepos,
    queryFn: () => api.get<{ items: GithubRepoOptionDto[] }>('/api/admin/github/repos').then((r) => r.items),
    staleTime: 5 * 60_000,
    enabled,
  });

/** "Sync now": writes the fresh GitHub state into every cached copy of the project. */
export function useSyncNow() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.post<{ github: GithubDto }>(`/api/admin/projects/${id}/sync`),
    onSuccess: ({ github }, id) => {
      qc.setQueryData<AdminProjectDto>(qk.project(id), (p) => (p ? { ...p, github } : p));
      qc.setQueriesData<AdminProjectDto[]>({ queryKey: qk.projectsAll }, (list) =>
        Array.isArray(list) ? list.map((p) => (p.id === id ? { ...p, github } : p)) : list,
      );
      bumpNow();
      // Display name and description may come from GitHub.
      void qc.invalidateQueries({ queryKey: qk.project(id) });
      void qc.invalidateQueries({ queryKey: qk.projectsAll });
      void qc.invalidateQueries({ queryKey: qk.overview });
      if (github.syncStatus === 'error' && github.syncErrorKind) {
        toast.error('GitHub sync failed', { description: GITHUB_ERROR_KIND_LABELS[github.syncErrorKind] });
      } else {
        toast.success('GitHub synced');
      }
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
}

/** Logo actions (upload, favicon re-fetch, remove, mode). Each returns the fresh project. */
export function useLogoActions(id: number) {
  const qc = useQueryClient();
  const onSuccess = (p: AdminProjectDto) => {
    qc.setQueryData(qk.project(id), p);
    void qc.invalidateQueries({ queryKey: qk.projectsAll });
    void qc.invalidateQueries({ queryKey: qk.overview });
  };
  const base = `/api/admin/projects/${id}/logo`;
  return {
    upload: useMutation({
      mutationFn: (file: File) => api.upload<AdminProjectDto>(base, file),
      onSuccess: (p) => {
        onSuccess(p);
        toast.success('Logo uploaded');
      },
    }),
    refetch: useMutation({
      mutationFn: () => api.post<AdminProjectDto>(`${base}/favicon`),
      onSuccess: (p) => {
        onSuccess(p);
        toast.success('Favicon updated');
      },
      onError: (e) => toast.error(errorMessage(e)),
    }),
    remove: useMutation({
      mutationFn: () => api.delete<AdminProjectDto>(base),
      onSuccess: (p) => {
        onSuccess(p);
        toast.success('Uploaded logo removed');
      },
      onError: (e) => toast.error(errorMessage(e)),
    }),
    setMode: useMutation({
      mutationFn: (logoMode: LogoMode) => api.patch<AdminProjectDto>(base, { logoMode }),
      onSuccess,
      onError: (e) => toast.error(errorMessage(e)),
    }),
  };
}
