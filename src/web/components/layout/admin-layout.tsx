import type { SessionInfo } from '@shared/schemas/auth';
import type { OverviewDto } from '@shared/types';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  ChevronRight,
  CircleAlert,
  Cpu,
  LayoutDashboard,
  Loader2,
  LogOut,
  Plus,
  Shapes,
  TriangleAlert,
  User,
} from 'lucide-react';
import { useEffect } from 'react';
import { Link, Navigate, NavLink, Outlet, useLocation, useMatch, useNavigate } from 'react-router';
import { RelativeTime } from '@/components/relative-time';
import { ThemeToggle } from '@/components/theme-toggle';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/menu';
import { Wordmark } from '@/components/wordmark';
import { useProject } from '@/features/admin/hooks';
import { useLogout, useSession } from '@/features/auth/use-session';
import { api, setUnauthenticatedHandler } from '@/lib/api';
import { freshnessOf } from '@/lib/freshness';
import { ADMIN_POLL_MS, qk } from '@/lib/query';
import { useNow } from '@/lib/use-now';
import { cn } from '@/lib/utils';

// `also`: extra path prefixes that keep the item highlighted (project pages live under Dashboard).
const NAV = [
  { to: '/admin', label: 'Dashboard', icon: LayoutDashboard, end: true, also: ['/admin/projects'] },
  { to: '/admin/incidents', label: 'Incidents', icon: CircleAlert, end: false, also: [] },
  { to: '/admin/technologies', label: 'Technologies', icon: Shapes, end: false, also: [] },
  { to: '/admin/system', label: 'System', icon: Cpu, end: false, also: [] },
];

export function AdminLayout() {
  const session = useSession();
  const location = useLocation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const logout = useLogout();

  useEffect(() => {
    setUnauthenticatedHandler(() => {
      qc.setQueryData<SessionInfo>(qk.session, { authenticated: false });
    });
    return () => setUnauthenticatedHandler(null);
  }, [qc]);

  if (session.isPending) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <Loader2 className="size-5 animate-spin text-muted" aria-label="Loading" />
      </div>
    );
  }
  if (!session.data?.authenticated) {
    const next = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?next=${next}`} replace />;
  }
  const username = session.data.user.username;

  return (
    <div className="flex min-h-dvh">
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-border border-r bg-surface-sunken px-3 py-5 lg:flex">
        <div className="px-2">
          <Wordmark to="/admin" sub="Project Monitor" mark />
        </div>
        <nav className="mt-8 grid gap-0.5" aria-label="Admin">
          {NAV.map((n) => (
            <NavItem key={n.to} {...n} />
          ))}
        </nav>
        <div className="mt-auto px-2">
          <MonitorPulse />
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-border border-b bg-background/95 px-4 backdrop-blur-sm sm:px-6">
          <div className="lg:hidden">
            <Wordmark to="/admin" sub="Project Monitor" mark />
          </div>
          <Breadcrumbs />
          <div className="flex-1" />
          <MonitorFreshness />
          <Button size="sm" onClick={() => navigate('/admin/projects/new')}>
            <Plus /> New project
          </Button>
          <ThemeToggle />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Account">
                <User />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel>{username}</DropdownMenuLabel>
              <DropdownMenuItem asChild>
                <Link to="/">View public site ↗</Link>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={() => logout.mutate(undefined, { onSettled: () => navigate('/login') })}
              >
                <LogOut /> Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </header>
        <nav
          className="flex gap-1 overflow-x-auto border-border border-b px-3 py-2 lg:hidden"
          aria-label="Admin sections"
        >
          {NAV.map((n) => (
            <NavItem key={n.to} {...n} compact />
          ))}
        </nav>
        <main className="mx-auto w-full max-w-[1200px] flex-1 px-4 py-6 sm:px-6 sm:py-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

function NavItem({
  to,
  label,
  icon: Icon,
  end,
  also,
  compact,
}: (typeof NAV)[number] & { compact?: boolean }) {
  const { pathname } = useLocation();
  const parentActive = also.some((prefix) => pathname.startsWith(prefix));
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive: exact }) => {
        const isActive = exact || parentActive;
        return cn(
          'flex h-9 items-center gap-2.5 rounded-md px-2.5 font-medium text-sm transition-colors duration-150',
          compact && 'h-8 shrink-0',
          isActive
            ? 'bg-surface-raised text-foreground'
            : 'text-muted hover:bg-surface hover:text-foreground',
        );
      }}
    >
      <Icon className="size-4" aria-hidden />
      {label}
    </NavLink>
  );
}

/**
 * Top-bar breadcrumbs (sm+) for pages below Dashboard. Top-level sections have their own heading
 * and get no trail. Project names come from the shared project query cache.
 */
function Breadcrumbs() {
  const { pathname } = useLocation();
  const match = useMatch('/admin/projects/:id/*');
  const rawId = match?.params.id;
  const id = rawId && /^\d+$/.test(rawId) ? Number(rawId) : null;
  const project = useProject(id ?? 0, id !== null);

  const crumbs: { label: string; to?: string }[] = [{ label: 'Dashboard', to: '/admin' }];
  if (rawId === 'new') crumbs.push({ label: 'New project' });
  else if (id !== null) {
    const name = project.data?.displayName ?? '…';
    if (pathname.endsWith('/edit'))
      crumbs.push({ label: name, to: `/admin/projects/${id}` }, { label: 'Edit' });
    else crumbs.push({ label: name });
  }
  if (crumbs.length < 2) return null;
  return (
    <nav aria-label="Breadcrumb" className="hidden min-w-0 sm:block">
      <ol className="flex min-w-0 items-center gap-1.5 text-sm">
        {crumbs.map((c, i) => {
          const last = i === crumbs.length - 1;
          return (
            <li key={c.to ?? c.label} className="flex min-w-0 items-center gap-1.5">
              {i > 0 ? <ChevronRight className="size-3.5 shrink-0 text-subtle" aria-hidden /> : null}
              {c.to && !last ? (
                <Link to={c.to} className="truncate text-muted hover:text-foreground">
                  {c.label}
                </Link>
              ) : (
                <span aria-current="page" className="truncate font-medium text-foreground">
                  {c.label}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function useOverviewQuery() {
  return useQuery({
    queryKey: qk.overview,
    queryFn: () => api.get<OverviewDto>('/api/admin/overview'),
    refetchInterval: ADMIN_POLL_MS,
  });
}

/** Small "monitor alive" indicator in the sidebar, fed by the shared overview query. */
function MonitorPulse() {
  const { data } = useOverviewQuery();
  const now = useNow();
  const ok =
    data?.monitor.jobsEnabled &&
    data.monitor.lastTickAt !== null &&
    freshnessOf(now - data.monitor.lastTickAt) === 'ok';
  return (
    <div className="flex items-center gap-2 text-muted text-xs">
      <Activity className={cn('size-3.5', ok ? 'text-success' : 'text-warning')} aria-hidden />
      {data ? (ok ? 'Monitor running' : 'Monitor not running') : 'Checking monitor…'}
    </div>
  );
}

/**
 * Topbar freshness (DESIGN §10.3): "Last check 12 s ago" with a dot, `warning` after 90 s and
 * `danger` after 5 min. A stale monitor also swaps the dot for a warning icon (never color alone).
 */
function MonitorFreshness() {
  const { data } = useOverviewQuery();
  const now = useNow();
  if (!data) return null;
  const last = data.monitor.lastTickAt;
  const f = data.monitor.jobsEnabled ? freshnessOf(last === null ? null : now - last) : 'warning';
  return (
    <Link
      to="/admin/system"
      className="hidden items-center gap-2 rounded-md px-2 py-1 text-muted text-xs hover:text-foreground sm:flex"
      title="Monitor status"
    >
      {f === 'ok' ? (
        <span className="size-2 rounded-full bg-success" aria-hidden />
      ) : (
        <TriangleAlert
          className={cn('size-3.5', f === 'danger' ? 'text-danger' : 'text-warning')}
          aria-hidden
        />
      )}
      <span className={cn(f === 'danger' && 'text-danger', f === 'warning' && 'text-warning')}>
        {!data.monitor.jobsEnabled ? (
          'Jobs disabled'
        ) : last === null ? (
          'No checks yet'
        ) : (
          <>
            Last check <RelativeTime t={last} />
            {f === 'ok' ? null : <span className="sr-only"> (monitor stale)</span>}
          </>
        )}
      </span>
    </Link>
  );
}
