import { ERROR_KIND_LABELS } from '@shared/constants';
import { formatMs } from '@shared/format';
import type { CheckDto, Paginated } from '@shared/types';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Hand, Repeat } from 'lucide-react';
import { ErrorState } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Tooltip } from '@/components/ui/menu';
import { Skeleton } from '@/components/ui/misc';
import { Table, TBody, Td, THead, Th, Tr } from '@/components/ui/table';
import { api, errorMessage } from '@/lib/api';
import { ADMIN_POLL_MS, qk } from '@/lib/query';
import { formatAbsolute, formatTable } from '@/lib/relative-time';
import { cn } from '@/lib/utils';

const OUTCOME = {
  up: { label: 'Up', cls: 'text-success' },
  slow: { label: 'Slow', cls: 'text-warning' },
  fail: { label: 'Fail', cls: 'text-danger' },
} as const;

export function ChecksTable({ projectId }: { projectId: number }) {
  const q = useInfiniteQuery({
    queryKey: qk.checks(projectId),
    queryFn: ({ pageParam }) =>
      api.get<Paginated<CheckDto>>(
        `/api/admin/projects/${projectId}/checks?limit=25${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ''}`,
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    refetchInterval: ADMIN_POLL_MS,
  });
  if (q.isPending) return <Skeleton className="h-48 w-full" />;
  if (q.isError) return <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />;
  const rows = q.data.pages.flatMap((p) => p.items);
  if (rows.length === 0)
    return <p className="py-6 text-center text-muted text-sm">No checks recorded yet.</p>;
  return (
    <div className="grid gap-3">
      <div className="overflow-x-auto">
        <Table>
          <THead>
            <Tr>
              <Th>Time</Th>
              <Th>Result</Th>
              <Th className="text-right">HTTP</Th>
              <Th className="text-right">Response</Th>
              <Th>Details</Th>
            </Tr>
          </THead>
          <TBody>
            {rows.map((c) => (
              <Tr key={c.id}>
                <Td className="whitespace-nowrap font-mono text-xs tnum" title={formatAbsolute(c.checkedAt)}>
                  {formatTable(c.checkedAt)}
                </Td>
                <Td>
                  <span
                    className={cn(
                      'inline-flex items-center gap-1.5 font-medium text-xs',
                      OUTCOME[c.outcome].cls,
                    )}
                  >
                    {OUTCOME[c.outcome].label}
                    {c.isConfirmation ? (
                      <Tooltip content="Confirmation re-check">
                        <Repeat className="size-3 text-muted" aria-label="Confirmation re-check" />
                      </Tooltip>
                    ) : null}
                    {c.isManual ? (
                      <Tooltip content="Manual check">
                        <Hand className="size-3 text-muted" aria-label="Manual check" />
                      </Tooltip>
                    ) : null}
                  </span>
                </Td>
                <Td className="text-right font-mono text-xs tnum">{c.httpStatus ?? '—'}</Td>
                <Td className="text-right font-mono text-xs tnum">{formatMs(c.responseMs)}</Td>
                <Td className="max-w-[320px] truncate text-muted text-xs" title={c.errorDetail ?? undefined}>
                  {c.errorKind ? ERROR_KIND_LABELS[c.errorKind] : ''}
                  {c.errorDetail ? ` — ${c.errorDetail}` : ''}
                </Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      </div>
      {q.hasNextPage ? (
        <div className="flex justify-center">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => q.fetchNextPage()}
            disabled={q.isFetchingNextPage}
          >
            Load older checks
          </Button>
        </div>
      ) : null}
    </div>
  );
}
