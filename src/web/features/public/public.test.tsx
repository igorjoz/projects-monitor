import type { PublicProjectCard, PublicProjectDetail, PublicStats } from '@shared/schemas/public';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { PublicLayout } from '@/components/layout/public-layout';
import { PublicProjectCard as CardView } from '@/components/public-project-card';
import { TooltipProvider } from '@/components/ui/menu';
import { ThemeProvider } from '@/lib/theme';
import { filterCards, HomePage, withFeatured } from './home-page';
import { PublicProjectPage } from './project-page';

const NOW = Date.now();
const react = { slug: 'react', name: 'React', iconPath: 'M0 0h24v24H0z' };
const ts = { slug: 'typescript', name: 'TypeScript' };

const cards: PublicProjectCard[] = [
  { slug: 'beta-tool', name: 'Beta Tool', stage: 'beta', technologies: [react], status: 'degraded' },
  {
    slug: 'globemory',
    name: 'Globemory',
    description: 'Interactive world-map journal.',
    stage: 'production',
    technologies: [react, ts],
    status: 'operational',
    uptime30d: 0.9998,
    uptimeDays: Array.from({ length: 30 }, () => 'up' as const),
    lastCommitAt: NOW - 2 * 3_600_000,
    appUrl: 'https://www.globemory.app/',
    logo: { initials: 'G' },
  },
  { slug: 'secret-thing' },
];

const stats: PublicStats = {
  projectCount: 3,
  byStage: { beta: 1, production: 1 },
  technologyCount: 2,
  statusCounts: { operational: 1, degraded: 1, down: 0 },
  lastCommitAt: NOW - 2 * 3_600_000,
};

let routes: [RegExp, number, unknown][] = [];
const EMPTY: [RegExp, number, unknown][] = [
  [/\/api\/public\/projects$/, 200, { items: [] }],
  [/\/api\/public\/stats$/, 200, { projectCount: 0, byStage: {}, technologyCount: 0 }],
  [/\/api\/public\/technologies$/, 200, { items: [] }],
];
const FULL: [RegExp, number, unknown][] = [
  [/\/api\/public\/projects$/, 200, { items: cards }],
  [/\/api\/public\/stats$/, 200, stats],
  [/\/api\/public\/technologies$/, 200, { items: [react, ts] }],
  [
    /\/api\/public\/projects\/globemory$/,
    200,
    { ...cards[1]!, uptime: { '24h': 1, '7d': 0.9995, '30d': 0.9998 } } satisfies PublicProjectDetail,
  ],
  [
    /\/uptime\?range=/,
    200,
    { range: '30d', percent: 0.9998, coverage: 1, segments: [{ start: NOW - 1000, end: NOW, state: 'up' }] },
  ],
];

beforeAll(() => {
  window.matchMedia ??= ((q: string) => ({
    matches: false,
    media: q,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const hit = routes.find(([re]) => re.test(url));
      return new Response(
        JSON.stringify(hit ? hit[2] : { error: { code: 'not_found', message: 'Not found.' } }),
        { status: hit ? hit[1] : 404, headers: { 'content-type': 'application/json' } },
      );
    }),
  );
});
afterEach(() => vi.clearAllMocks());

function renderPublic(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [
      {
        element: <PublicLayout />,
        children: [
          { path: '/', element: <HomePage /> },
          { path: '/p/:slug', element: <PublicProjectPage /> },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  render(
    <ThemeProvider>
      <QueryClientProvider client={qc}>
        <TooltipProvider>
          <RouterProvider router={router} />
        </TooltipProvider>
      </QueryClientProvider>
    </ThemeProvider>,
  );
  return router;
}

describe('public dashboard', () => {
  it('with no public projects: hero, empty state and zero stats', async () => {
    routes = EMPTY;
    renderPublic('/');
    expect(screen.getByRole('heading', { level: 1, name: 'Always building.' })).toBeInTheDocument();
    expect(await screen.findByText('Nothing to show yet')).toBeInTheDocument();
    expect(screen.getByText('Projects will appear here soon.')).toBeInTheDocument();
    const statValue = (label: string) => screen.getByText(label).parentElement?.parentElement?.textContent;
    expect(statValue('Projects')).toBe('Projects0');
    expect(statValue('Technologies')).toBe('Technologies0');
    expect(screen.queryByText('Operational')).not.toBeInTheDocument();
    expect(screen.queryByText('Last commit')).not.toBeInTheDocument();
  });

  it('footer credit and a discreet sign-in link', async () => {
    routes = EMPTY;
    renderPublic('/');
    expect(screen.getByText(/Designed & developed by Igor Józefowicz/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'igorjoz.com ↗' })).toHaveAttribute(
      'href',
      'https://igorjoz.com',
    );
    expect(screen.getAllByRole('link', { name: 'Sign in' })[0]).toHaveAttribute('href', '/login');
  });

  it('renders cards with the featured production project first, and hidden fields collapse', async () => {
    routes = FULL;
    renderPublic('/');
    const items = await screen.findAllByRole('article');
    expect(items).toHaveLength(3);
    expect(within(items[0]!).getByText('Globemory')).toBeInTheDocument();
    expect(within(items[0]!).getByText('99.98%')).toBeInTheDocument();
    expect(within(items[0]!).getByRole('link', { name: /globemory\.app/ })).toBeInTheDocument();
    expect(within(items[0]!).getByText('2 hours ago')).toBeInTheDocument();
    // A card that exposes nothing but its slug: "Unnamed project", no badges, no footer.
    const bare = items[2]!;
    expect(within(bare).getByText('Unnamed project')).toBeInTheDocument();
    expect(within(bare).queryByRole('contentinfo')).toBeNull();
    expect(bare.textContent).not.toMatch(/hidden/i);
    const operational = screen
      .getAllByText('Operational')
      .map((el) => el.parentElement?.parentElement?.textContent)
      .find((t) => t?.startsWith('Operational'));
    expect(operational).toBe('Operational1 / 2');
  });

  it('filters by stage and technology, reflected in the URL', async () => {
    routes = FULL;
    const router = renderPublic('/?tech=typescript');
    expect(await screen.findByText('1 project')).toBeInTheDocument();
    expect(screen.getAllByRole('article')).toHaveLength(1);

    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(await screen.findByText('3 projects')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Beta' }));
    expect(router.state.location.search).toBe('?stage=beta');
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(screen.getByText('Beta Tool')).toBeInTheDocument();
  });
});

describe('filter helpers', () => {
  it('a hidden stage or stack never matches a filter', () => {
    expect(filterCards(cards, 'beta', []).map((c) => c.slug)).toEqual(['beta-tool']);
    expect(filterCards(cards, null, ['react', 'typescript']).map((c) => c.slug)).toEqual(['globemory']);
    expect(filterCards(cards, 'idea', [])).toEqual([]);
  });
  it('moves the first production card to the front', () => {
    const r = withFeatured(cards);
    expect(r.featured).toBe('globemory');
    expect(r.cards.map((c) => c.slug)).toEqual(['globemory', 'beta-tool', 'secret-thing']);
    expect(withFeatured([cards[0]!]).featured).toBeNull();
  });
});

describe('public project card', () => {
  it('a hidden name shows a neutral glyph instead of initials', () => {
    const { container } = render(<CardView card={{ slug: 'x', stage: 'idea' }} linked={false} />);
    expect(screen.getByText('Unnamed project')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/^X/);
    expect(container.querySelector('svg')).not.toBeNull();
  });
});

describe('public project page', () => {
  it('shows only what the project exposes', async () => {
    routes = FULL;
    renderPublic('/p/globemory');
    expect(await screen.findByRole('heading', { level: 1, name: 'Globemory' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Uptime' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'HTTP response time' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Visit globemory\.app/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Repository/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/incident/i)).not.toBeInTheDocument();
  });

  it('a private or unknown slug shows "Project not found"', async () => {
    routes = FULL;
    renderPublic('/p/nope');
    expect(await screen.findByText('Project not found')).toBeInTheDocument();
  });
});
