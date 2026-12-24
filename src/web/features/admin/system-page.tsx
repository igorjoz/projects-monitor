import { GITHUB_ERROR_KIND_LABELS } from '@shared/constants';
import { formatDuration, formatMs } from '@shared/format';
import type { SystemDto } from '@shared/types';
import { CircleCheck, CircleMinus, CircleX, Loader2, Send, TriangleAlert } from 'lucide-react';
import { type ReactNode, useEffect } from 'react';
import { RelativeTime } from '@/components/relative-time';
import { ErrorState } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/misc';
import { Table, TBody, Td, THead, Th, Tr } from '@/components/ui/table';
import { errorMessage } from '@/lib/api';
import { freshnessOf } from '@/lib/freshness';
import { formatAbsolute } from '@/lib/relative-time';
import { useNow } from '@/lib/use-now';
import { cn } from '@/lib/utils';
import { useGithubStatus, useSystem, useTestEmail } from './hooks';

const bytes = (n: number) =>
  n < 1024 ? `${n} B` : n < 1024 ** 2 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 ** 2).toFixed(1)} MB`;

function Flag({ on, label }: { on: boolean; label: string }) {
  return (
    <li className="flex items-center gap-2 text-sm">
      {on ? (
        <CircleCheck className="size-4 text-success" aria-hidden />
      ) : (
        <CircleMinus className="size-4 text-subtle" aria-hidden />
      )}
      {label}
      <span className="text-muted">{on ? 'configured' : 'not configured'}</span>
    </li>
  );
}

export function SystemPage() {
  const sys = useSystem();
  const github = useGithubStatus();
  const testEmail = useTestEmail();
  useEffect(() => {
    document.title = 'System — Project Monitor';
  }, []);
  if (sys.isPending) return <Skeleton className="h-96" />;
  if (sys.isError) return <ErrorState message={errorMessage(sys.error)} onRetry={() => sys.refetch()} />;
  const s = sys.data;
  return (
    <div className="grid gap-6">
      <div>
        <h1 className="font-semibold text-2xl tracking-[-0.01em]">System</h1>
        <p className="mt-1 text-muted text-sm">
          Version <span className="font-mono">{s.version}</span> · started <RelativeTime t={s.startedAt} />
        </p>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <MonitorCard monitor={s.monitor} heartbeat={s.heartbeatConfigured} jobsEnabled={s.jobs.length > 0} />
        <Card>
          <CardHeader>
            <CardTitle>Email</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm">
            <ul>
              <Flag on={s.smtpConfigured} label="SMTP" />
            </ul>
            {s.smtpConfigured ? (
              <>
                <p className="text-muted text-xs">
                  Sends a test message to the ALERT_TO recipients right away, bypassing the outbox.
                </p>
                <Button
                  variant="secondary"
                  size="sm"
                  className="justify-self-start"
                  onClick={() => testEmail.mutate()}
                  disabled={testEmail.isPending}
                >
                  {testEmail.isPending ? <Loader2 className="animate-spin" /> : <Send />} Send test email
                </Button>
              </>
            ) : (
              <p className="text-muted text-xs">Set the SMTP_* variables to get down and recovery emails.</p>
            )}
          </CardContent>
        </Card>
        {!s.githubConfigured ? (
          <Card>
            <CardHeader>
              <CardTitle>GitHub token</CardTitle>
            </CardHeader>
            <CardContent>
              <ul>
                <Flag on={false} label="GitHub token" />
              </ul>
              <p className="mt-3 text-muted text-xs">
                Set GITHUB_TOKEN to sync repository metadata and commits.
              </p>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardHeader>
              <CardTitle>GitHub token</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 text-sm">
              {github.isPending ? (
                <Skeleton className="h-16" />
              ) : github.isError ? (
                <p className="text-danger">{errorMessage(github.error)}</p>
              ) : (
                <>
                  <Row
                    label="Status"
                    value={
                      github.data.valid ? (
                        <span className="inline-flex items-center gap-1 text-success">
                          <CircleCheck className="size-3.5" aria-hidden /> valid
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-danger">
                          <CircleX className="size-3.5" aria-hidden />{' '}
                          {github.data.error ? GITHUB_ERROR_KIND_LABELS[github.data.error] : 'invalid'}
                        </span>
                      )
                    }
                  />
                  <Row label="Login" value={github.data.login ?? '—'} />
                  <Row
                    label="Expires"
                    value={
                      github.data.tokenExpiresAt ? formatAbsolute(github.data.tokenExpiresAt) : 'unknown'
                    }
                  />
                  <Row
                    label="Rate limit remaining"
                    value={github.data.rateLimit.remaining?.toLocaleString('en') ?? '—'}
                  />
                </>
              )}
            </CardContent>
          </Card>
        )}
        <Card>
          <CardHeader>
            <CardTitle>Database</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm">
            <Row label="File size" value={bytes(s.db.sizeBytes)} />
            <Row label="WAL size" value={bytes(s.db.walBytes)} />
            {Object.entries(s.db.rows).map(([t, n]) => (
              <Row key={t} label={t} value={n.toLocaleString('en')} />
            ))}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Background jobs</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <THead>
              <Tr>
                <Th>Job</Th>
                <Th>Schedule</Th>
                <Th>Last run</Th>
                <Th className="text-right">Duration</Th>
                <Th>Status</Th>
              </Tr>
            </THead>
            <TBody>
              {s.jobs.map((j) => (
                <Tr key={j.name}>
                  <Td className="font-medium">{j.name}</Td>
                  <Td className="font-mono text-muted text-xs">{j.schedule}</Td>
                  <Td className="text-xs">{j.lastStartedAt ? <RelativeTime t={j.lastStartedAt} /> : '—'}</Td>
                  <Td className="text-right font-mono text-xs tnum">{formatMs(j.lastDurationMs)}</Td>
                  <Td className="text-xs">
                    {j.running ? (
                      <span className="text-info">running</span>
                    ) : j.lastError ? (
                      <span className="inline-flex items-center gap-1 text-danger" title={j.lastError}>
                        <CircleX className="size-3.5" /> error
                      </span>
                    ) : j.lastFinishedAt ? (
                      <span className="text-success">ok</span>
                    ) : (
                      <span className="text-muted">not run yet</span>
                    )}
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
          {s.jobs.length === 0 ? <p className="py-4 text-muted text-sm">Jobs are disabled.</p> : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Monitor offline periods</CardTitle>
        </CardHeader>
        <CardContent>
          {s.systemGaps.length === 0 ? (
            <p className="text-muted text-sm">None recorded.</p>
          ) : (
            <ul className="grid gap-2 text-sm">
              {s.systemGaps.map((g) => (
                <li key={g.startedAt} className="flex flex-wrap justify-between gap-2">
                  <span>{formatAbsolute(g.startedAt)}</span>
                  <span className="font-mono text-muted tnum">{formatDuration(g.endedAt - g.startedAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex justify-between gap-4">
      <span className="text-muted">{label}</span>
      <span className="font-mono tnum">{value}</span>
    </div>
  );
}

function MonitorCard({
  monitor: m,
  heartbeat,
  jobsEnabled,
}: {
  monitor: SystemDto['monitor'];
  heartbeat: boolean;
  jobsEnabled: boolean;
}) {
  const now = useNow();
  const f = freshnessOf(m.lastTickAt === null ? null : now - m.lastTickAt);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Monitor</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3 text-sm">
        <Row
          label="Last tick"
          value={
            m.lastTickAt === null ? (
              <span className="inline-flex items-center gap-1 text-danger">
                <TriangleAlert className="size-3.5" aria-hidden /> never
              </span>
            ) : (
              <span
                className={cn(
                  'inline-flex items-center gap-1',
                  f === 'warning' && 'text-warning',
                  f === 'danger' && 'text-danger',
                )}
              >
                {f === 'ok' ? null : <TriangleAlert className="size-3.5" aria-hidden />}
                <RelativeTime t={m.lastTickAt} />
                {f === 'ok' ? null : ' · stale'}
              </span>
            )
          }
        />
        <Row label="Tick lag" value={m.tickLagMs === null ? '—' : formatDuration(m.tickLagMs)} />
        <Row label="Checks per minute" value={m.checksPerMinute.toLocaleString('en')} />
        <Row label="Checks in flight" value={m.inFlight} />
        <Row label="Background jobs" value={jobsEnabled ? 'enabled' : 'disabled'} />
        <Row label="External heartbeat" value={heartbeat ? 'configured' : 'not configured'} />
      </CardContent>
    </Card>
  );
}
