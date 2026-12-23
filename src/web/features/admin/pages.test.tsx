import type { AdminProjectDto, OverviewDto, ResponseSeriesDto, UptimeDto } from '@shared/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/menu';
import { ThemeProvider } from '@/lib/theme';
import { DashboardPage } from './dashboard-page';
import { ProjectDetailsPage } from './project-details-page';
import { ProjectEditorPage } from './project-editor-page';

const NOW = Date.now();

const project: AdminProjectDto = {
  id: 1,
  publicSlug: 'example',
  displayName: 'Example App',
  displayDescription: null,
  nameOverride: 'Example App',
  descriptionOverride: null,
  appUrl: 'https://example.com/',
  stage: 'production',
  isPublic: false,
  sortOrder: 0,
  logoMode: 'auto',
  monitoring: {
    enabled: true,
    checkIntervalS: 60,
    timeoutMs: 10000,
    degradedThresholdMs: 1500,
    failureThreshold: 2,
  },
  monitor: {
    status: 'down',
    verifying: false,
    consecutiveFailures: 3,
    lastCheckAt: NOW - 30_000,
    lastResponseMs: null,
    lastHttpStatus: 503,
    lastFailureKind: 'http_status',
    nextCheckAt: NOW + 30_000,
    statusChangedAt: NOW - 120_000,
    openIncidentId: 1,
  },
  github: null,
  technologies: [
    { id: 1, slug: 'react', name: 'React', iconPath: 'M0 0h24v24H0z', hex: '61DAFB', isCustom: false },
  ],
  visibility: {} as AdminProjectDto['visibility'],
  uptime7d: 0.9871,
  createdAt: NOW,
  updatedAt: NOW,
};

const overview: OverviewDto = {
  counts: {
    pending: 0,
    operational: 0,
    degraded: 0,
    down: 1,
    paused: 0,
    not_monitored: 0,
    total: 1,
    archived: 0,
  },
  activeIncidents: [],
  recentCommits: [],
  monitor: { lastTickAt: NOW, jobsEnabled: true },
  github: { configured: false },
  smtp: { configured: true },
};

const uptime: UptimeDto = {
  range: '24h',
  since: null,
  percent: 0.95,
  coverage: 0.5,
  coveredMs: 1000,
  downMs: 50,
  degradedMs: 0,
  pausedMs: 0,
  gapMs: 0,
  segments: [
    { start: NOW - 3_600_000, end: NOW - 1_800_000, state: 'up', uptime: 1, downMs: 0, coverage: 1 },
    { start: NOW - 1_800_000, end: NOW, state: 'down', uptime: 0.9, downMs: 50, coverage: 1 },
  ],
};

const rt: ResponseSeriesDto = {
  range: '24h',
  thresholdMs: 1500,
  summary: { lastMs: 120, avgMs: 120, minMs: 100, maxMs: 140 },
  points: [
    {
      t: NOW - 1_800_000,
      end: NOW,
      avgMs: 120,
      minMs: 100,
      maxMs: 140,
      p95Ms: 140,
      failCount: 0,
      hasDowntime: false,
    },
  ],
};

const ROUTES: [RegExp, unknown][] = [
  [/\/api\/admin\/overview$/, overview],
  [/\/api\/admin\/projects\?/, { items: [project] }],
  [/\/api\/admin\/projects\/1$/, project],
  [/\/uptime\?/, uptime],
  [/\/response-times\?/, rt],
  [/\/checks\?/, { items: [], nextCursor: null }],
  [/\/api\/admin\/incidents\?/, { items: [], nextCursor: null }],
  [/\/api\/admin\/technologies$/, { items: project.technologies }],
];

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  window.matchMedia ??= ((q: string) => ({
    matches: false,
    media: q,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const hit = ROUTES.find(([re]) => re.test(url));
      return new Response(JSON.stringify(hit ? hit[1] : { error: { code: 'not_found', message: 'nf' } }), {
        status: hit ? 200 : 404,
        headers: { 'content-type': 'application/json' },
      });
    }),
  );
});

afterEach(() => vi.clearAllMocks());

function renderAt(path: string, routePath: string, element: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([{ path: routePath, element }], { initialEntries: [path] });
  return render(
    <ThemeProvider>
      <QueryClientProvider client={qc}>
        <TooltipProvider>
          <RouterProvider router={router} />
        </TooltipProvider>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

describe('admin pages render with API data', () => {
  it('dashboard', async () => {
    renderAt('/admin', '/admin', <DashboardPage />);
    expect(await screen.findByText('Example App')).toBeInTheDocument();
    expect(screen.getAllByText('Down').length).toBeGreaterThan(0);
    expect(screen.getByText('98.71%')).toBeInTheDocument();
  });

  it('project details', async () => {
    renderAt('/admin/projects/1', '/admin/projects/:id', <ProjectDetailsPage />);
    expect(await screen.findByRole('heading', { name: 'Example App' })).toBeInTheDocument();
    expect(await screen.findByText('95.00%')).toBeInTheDocument();
    expect(await screen.findByText('No incidents recorded.')).toBeInTheDocument();
  });

  it('project editor (edit)', async () => {
    renderAt('/admin/projects/1/edit', '/admin/projects/:id/edit', <ProjectEditorPage />);
    expect(await screen.findByDisplayValue('Example App')).toBeInTheDocument();
    expect(screen.getByDisplayValue('https://example.com/')).toBeInTheDocument();
  });

  it('project editor (new)', async () => {
    renderAt('/admin/projects/new', '/admin/projects/new', <ProjectEditorPage />);
    expect(await screen.findByRole('button', { name: 'Create project' })).toBeInTheDocument();
  });
});
