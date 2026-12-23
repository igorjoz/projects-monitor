import type { Range } from '@shared/constants';
import type {
  PublicProjectCard,
  PublicProjectDetail,
  PublicResponseSeries,
  PublicStats,
  PublicTechnology,
  PublicUptime,
} from '@shared/schemas/public';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { PUBLIC_POLL_MS, qk } from '@/lib/query';

const enc = encodeURIComponent;

export const usePublicProjects = () =>
  useQuery({
    queryKey: qk.publicProjects,
    queryFn: () => api.get<{ items: PublicProjectCard[] }>('/api/public/projects').then((r) => r.items),
    refetchInterval: PUBLIC_POLL_MS,
  });

export const usePublicStats = () =>
  useQuery({
    queryKey: qk.publicStats,
    queryFn: () => api.get<PublicStats>('/api/public/stats'),
    refetchInterval: PUBLIC_POLL_MS,
  });

export const usePublicTechnologies = () =>
  useQuery({
    queryKey: qk.publicTechnologies,
    queryFn: () => api.get<{ items: PublicTechnology[] }>('/api/public/technologies').then((r) => r.items),
    staleTime: 5 * 60_000,
  });

export const usePublicProject = (slug: string) =>
  useQuery({
    queryKey: qk.publicProject(slug),
    queryFn: () => api.get<PublicProjectDetail>(`/api/public/projects/${enc(slug)}`),
    refetchInterval: PUBLIC_POLL_MS,
  });

export const usePublicUptime = (slug: string, range: Range, enabled: boolean) =>
  useQuery({
    queryKey: qk.publicUptime(slug, range),
    queryFn: () => api.get<PublicUptime>(`/api/public/projects/${enc(slug)}/uptime?range=${range}`),
    refetchInterval: PUBLIC_POLL_MS * 2,
    placeholderData: keepPreviousData,
    enabled,
  });

export const usePublicResponseTimes = (slug: string, range: Range, enabled: boolean) =>
  useQuery({
    queryKey: qk.publicResponseTimes(slug, range),
    queryFn: () =>
      api.get<PublicResponseSeries>(`/api/public/projects/${enc(slug)}/response-times?range=${range}`),
    refetchInterval: PUBLIC_POLL_MS * 2,
    placeholderData: keepPreviousData,
    enabled,
  });
