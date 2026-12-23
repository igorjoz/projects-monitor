import type { Range } from '@shared/constants';
import { QueryClient } from '@tanstack/react-query';
import { ApiError } from './api';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      refetchOnWindowFocus: true,
      retry: (count, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2,
    },
  },
});

/** Centralised query keys. */
export const qk = {
  session: ['session'] as const,
  overview: ['admin', 'overview'] as const,
  projects: (filters: Record<string, unknown> = {}) => ['admin', 'projects', filters] as const,
  projectsAll: ['admin', 'projects'] as const,
  project: (id: number) => ['admin', 'project', id] as const,
  uptime: (id: number, range: Range) => ['admin', 'project', id, 'uptime', range] as const,
  responseTimes: (id: number, range: Range) => ['admin', 'project', id, 'rt', range] as const,
  checks: (id: number) => ['admin', 'project', id, 'checks'] as const,
  incidents: (filters: Record<string, unknown> = {}) => ['admin', 'incidents', filters] as const,
  incidentsAll: ['admin', 'incidents'] as const,
  technologies: ['admin', 'technologies'] as const,
  iconSearch: (q: string) => ['admin', 'icon-search', q] as const,
  system: ['admin', 'system'] as const,
  githubStatus: ['admin', 'github', 'status'] as const,
  githubRepos: ['admin', 'github', 'repos'] as const,
  publicPreview: (id: number) => ['admin', 'project', id, 'public-preview'] as const,
  publicProjects: ['public', 'projects'] as const,
  publicProject: (slug: string) => ['public', 'project', slug] as const,
  publicUptime: (slug: string, range: Range) => ['public', 'project', slug, 'uptime', range] as const,
  publicResponseTimes: (slug: string, range: Range) => ['public', 'project', slug, 'rt', range] as const,
  publicStats: ['public', 'stats'] as const,
  publicTechnologies: ['public', 'technologies'] as const,
};

/** The public dashboard refreshes every 60 s (ROADMAP §14.2). */
export const PUBLIC_POLL_MS = 60_000;

/** Admin data refreshes every 30 s (ROADMAP §14.2). */
export const ADMIN_POLL_MS = 30_000;
