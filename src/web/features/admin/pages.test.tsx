import type { AdminProjectDto, OverviewDto, ResponseSeriesDto, UptimeDto } from '@shared/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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
  logo: { mode: 'auto', url: null, upload: null, favicon: null },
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
  uptime30d: null,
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
  recentCommits: [
    {
      projectId: 2,
      projectName: 'globemory-web-app',
      logoMode: 'auto',
      logoUrl: null,
      projectSlug: 'globemory',
      sha: 'a1b2c3d4e5f6',
      at: NOW - 2 * 3_600_000,
      message: 'Fix offline sync race',
    },
  ],
  monitor: { lastTickAt: NOW, jobsEnabled: true },
  github: { configured: true, tokenExpiresAt: NOW + 5 * 86_400_000 - 3_600_000, lastAuthErrorAt: null },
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

const githubProject: AdminProjectDto = {
  ...project,
  id: 2,
  publicSlug: 'globemory',
  displayName: 'globemory-web-app',
  nameOverride: null,
  descriptionOverride: 'My own description',
  logo: {
    mode: 'auto',
    url: '/api/logos/0f8c5f7e-4a51-4d7e-9a43-7d1c2b6e9f00?v=abc',
    upload: {
      url: '/api/logos/0f8c5f7e-4a51-4d7e-9a43-7d1c2b6e9f00?v=abc',
      mime: 'image/webp',
      width: 256,
      height: 256,
      createdAt: NOW - 86_400_000,
    },
    favicon: null,
  },
  github: {
    owner: 'igorjoz',
    repo: 'globemory-web-app',
    branchOverride: null,
    name: 'globemory-web-app',
    description: 'Travel journal',
    htmlUrl: 'https://github.com/igorjoz/globemory-web-app',
    isPrivate: true,
    defaultBranch: 'main',
    trackedBranch: 'main',
    lastCommit: {
      sha: 'a1b2c3d4e5f6',
      at: NOW - 2 * 3_600_000,
      message: 'Fix offline sync race',
      author: 'igorjoz',
      url: 'https://github.com/igorjoz/globemory-web-app/commit/a1b2c3d',
    },
    syncStatus: 'error',
    syncErrorKind: 'rate_limited',
    lastSyncAttemptAt: NOW - 60_000,
    lastSyncSuccessAt: NOW - 3 * 3_600_000,
  },
};

const previewCard = {
  slug: 'globemory',
  name: 'Preview Name From Server',
  stage: 'production',
  status: 'down',
};

const ROUTES: [RegExp, unknown][] = [
  [
    /\/public-preview$/,
    {
      card: previewCard,
      detail: previewCard,
      warnings: ['Commit messages from private repositories may reveal internal details.'],
    },
  ],
  [/\/api\/admin\/projects\/2$/, githubProject],
  [
    /\/api\/admin\/github\/status$/,
    {
      configured: true,
      valid: true,
      login: 'igorjoz',
      error: null,
      tokenExpiresAt: null,
      rateLimit: { remaining: 4999, resetAt: null },
      lastAuthErrorAt: null,
    },
  ],
  [/\/api\/admin\/overview$/, overview],
  [/\/api\/admin\/projects(\?|$)/, { items: [project, githubProject] }],
  [/\/api\/admin\/projects\/1$/, project],
  [/\/uptime\?range=7d/, { ...uptime, range: '7d', percent: 0.99 }],
  [/\/uptime\?range=30d/, { ...uptime, range: '30d', percent: 0.98 }],
  [/\/uptime\?/, uptime],
  [/\/response-times\?/, rt],
  [/\/checks\?/, { items: [], nextCursor: null }],
  [/\/api\/admin\/incidents\?/, { items: [], nextCursor: null }],
  [/\/api\/admin\/technologies$/, { items: project.technologies }],
];

beforeAll(() => {
  // Radix Select scrolls the selected option into view and captures the pointer.
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => {};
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
    vi.fn(async (url: string, _init?: RequestInit) => {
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
    expect(screen.getAllByText('98.71%').length).toBeGreaterThan(0);
    expect(await screen.findByText(/The GitHub token expires in 5 days/)).toBeInTheDocument();
    expect(screen.getAllByText('2 hours ago').length).toBeGreaterThan(0);
    expect(screen.getByText(/GitHub sync failed · rate limited/)).toBeInTheDocument();
    // M11 panels: no active incidents, recent commits across projects.
    expect(screen.getByText('No active incidents')).toBeInTheDocument();
    expect(screen.getByText('Fix offline sync race')).toBeInTheDocument();
  });

  it('dashboard: stat cards and filters go to the server through the URL', async () => {
    const user = userEvent.setup();
    renderAt('/admin', '/admin', <DashboardPage />);
    await screen.findByText('Example App');
    await user.click(screen.getByRole('button', { name: /^Down/ }));
    const listUrls = () =>
      vi
        .mocked(fetch)
        .mock.calls.map(([u]) => String(u))
        .filter((u) => u.startsWith('/api/admin/projects'));
    await vi.waitFor(() => expect(listUrls().some((u) => u.includes('status=down'))).toBe(true));
    expect(screen.getByRole('button', { name: /^Down/ })).toHaveAttribute('aria-pressed', 'true');

    await user.click(screen.getByRole('combobox', { name: 'Sort projects' }));
    await user.click(await screen.findByRole('option', { name: 'Sort: Uptime 30d' }));
    await vi.waitFor(() => expect(listUrls().some((u) => u.includes('sort=uptime30d'))).toBe(true));

    await user.type(screen.getByRole('searchbox', { name: 'Search projects' }), 'glob');
    await vi.waitFor(() => expect(listUrls().some((u) => u.includes('q=glob'))).toBe(true));
    // Typing is debounced: no request per keystroke.
    expect(listUrls().some((u) => /q=g(&|$)/.test(u))).toBe(false);
  });

  it('dashboard: table view is remembered and quick edit toggles Public in place', async () => {
    localStorage.removeItem('pm-dashboard-view');
    const user = userEvent.setup();
    const { unmount } = renderAt('/admin', '/admin', <DashboardPage />);
    await screen.findByText('Example App');
    await user.click(screen.getByRole('button', { name: 'Table view' }));
    expect(screen.getByRole('columnheader', { name: 'Uptime 7d' })).toBeInTheDocument();
    expect(localStorage.getItem('pm-dashboard-view')).toBe('table');
    unmount();

    renderAt('/admin', '/admin', <DashboardPage />);
    expect(await screen.findByRole('columnheader', { name: 'Last check' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Quick edit Example App' }));
    expect(await screen.findByRole('link', { name: /Open full editor/ })).toHaveAttribute(
      'href',
      '/admin/projects/1/edit',
    );
    await user.click(screen.getByRole('switch', { name: 'Public' }));
    await vi.waitFor(() =>
      expect(
        vi
          .mocked(fetch)
          .mock.calls.some(
            ([u, init]) => String(u) === '/api/admin/projects/1/visibility' && init?.method === 'PUT',
          ),
      ).toBe(true),
    );
    localStorage.removeItem('pm-dashboard-view');
  });

  it('project details: GitHub panel with last commit and stale notice', async () => {
    renderAt('/admin/projects/2', '/admin/projects/:id', <ProjectDetailsPage />);
    expect(await screen.findByRole('heading', { name: 'globemory-web-app' })).toBeInTheDocument();
    expect(screen.getByText('“Fix offline sync race”')).toBeInTheDocument();
    expect(screen.getByText('a1b2c3d')).toBeInTheDocument();
    expect(screen.getByText(/Last sync failed: rate limited/)).toBeInTheDocument();
    expect(screen.getByText(/GitHub data last updated/)).toBeInTheDocument();
    expect(screen.queryByText(/deployed/i)).not.toBeInTheDocument();
  });

  it('project editor shows fetched values with a reset action', async () => {
    renderAt('/admin/projects/2/edit', '/admin/projects/:id/edit', <ProjectEditorPage />);
    expect(await screen.findByText('Using GitHub name')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('globemory-web-app')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reset to GitHub value' })).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Default branch (main)')).toBeInTheDocument();
    // Once the token status loads, the repository field becomes the searchable picker.
    expect(await screen.findByRole('button', { name: 'Repository' })).toHaveTextContent(
      'igorjoz/globemory-web-app',
    );
  });

  it('project details', async () => {
    renderAt('/admin/projects/1', '/admin/projects/:id', <ProjectDetailsPage />);
    expect(await screen.findByRole('heading', { name: 'Example App' })).toBeInTheDocument();
    expect(await screen.findByText('95.00%')).toBeInTheDocument();
    // The other ranges are compared next to the headline figure.
    expect(await screen.findByText(/99\.00%/)).toBeInTheDocument();
    expect(await screen.findByText(/98\.00%/)).toBeInTheDocument();
    expect(await screen.findByText('No incidents recorded.')).toBeInTheDocument();
    // Pause and Delete live in the ⋯ menu; Edit stays a button.
    expect(screen.getByRole('button', { name: 'More actions' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Pause/ })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Edit/ })).toBeInTheDocument();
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

  it('project editor: logo section with the current logo and its actions', async () => {
    const { container } = renderAt(
      '/admin/projects/2/edit',
      '/admin/projects/:id/edit',
      <ProjectEditorPage />,
    );
    expect(await screen.findByText(/Showing: Uploaded logo/)).toBeInTheDocument();
    // Preview at 72 and 32 px, plus nothing else on this page.
    const imgs = container.querySelectorAll('img[src^="/api/logos/"]');
    expect(imgs).toHaveLength(2);
    expect(screen.getByRole('button', { name: /Remove upload/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Re-fetch favicon/ })).toBeEnabled();
    expect(screen.getByText('PNG, JPG, WebP, GIF or SVG · max 1 MB')).toBeInTheDocument();
    expect(screen.getByText('No favicon found yet.')).toBeInTheDocument();
  });

  it('project editor: a file over 1 MB is rejected before uploading', async () => {
    renderAt('/admin/projects/1/edit', '/admin/projects/:id/edit', <ProjectEditorPage />);
    const input = await screen.findByLabelText('Upload a logo');
    const big = new File([new Uint8Array(1024 * 1024 + 1)], 'big.png', { type: 'image/png' });
    await userEvent.upload(input, big);
    expect(await screen.findByText('The file is larger than 1 MB.')).toBeInTheDocument();
    const uploads = vi
      .mocked(fetch)
      .mock.calls.filter(([url, init]) => init?.method === 'POST' && String(url).endsWith('/logo'));
    expect(uploads).toEqual([]);
    expect(screen.queryByRole('button', { name: /Remove upload/ })).not.toBeInTheDocument();
  });

  it('project editor (new) explains the automatic favicon', async () => {
    renderAt('/admin/projects/new', '/admin/projects/new', <ProjectEditorPage />);
    expect(await screen.findByText(/fetched automatically/)).toBeInTheDocument();
  });

  it('project editor: visibility flags, private-repo rules and the server-built preview', async () => {
    renderAt('/admin/projects/2/edit', '/admin/projects/:id/edit', <ProjectEditorPage />);
    expect(await screen.findByRole('switch', { name: 'Public' })).toBeInTheDocument();
    // The repository is private: the link flag is disabled with an explanation.
    expect(screen.getByRole('checkbox', { name: 'Repository link' })).toBeDisabled();
    expect(screen.getByText('Repository is private.')).toBeInTheDocument();
    // The preview renders the card the server built, plus its warnings.
    expect(await screen.findByText('Preview Name From Server')).toBeInTheDocument();
    expect(
      screen.getByText('Commit messages from private repositories may reveal internal details.'),
    ).toBeInTheDocument();
    const call = vi
      .mocked(fetch)
      .mock.calls.find(([url, init]) => String(url).endsWith('/public-preview') && init?.method === 'POST');
    expect(JSON.parse(String(call?.[1]?.body))).toMatchObject({ isPublic: false, showRepoLink: false });
  });
});
