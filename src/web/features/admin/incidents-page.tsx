import type { IncidentDto, Paginated } from '@shared/types';
import { useInfiniteQuery, useMutation } from '@tanstack/react-query';
import { CircleCheck, Send } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { EmptyState, ErrorState } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/misc';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api, errorMessage } from '@/lib/api';
import { ADMIN_POLL_MS, qk } from '@/lib/query';
import { useOverview } from './hooks';
import { IncidentRow } from './incident-list';

type Filter = 'active' | 'resolved' | 'all';

export function IncidentsPage() {
  const [status, setStatus] = useState<Filter>('all');
  const overview = useOverview();
  const q = useInfiniteQuery({
    queryKey: qk.incidents({ status }),
    queryFn: ({ pageParam }) =>
      api.get<Paginated<IncidentDto>>(
        `/api/admin/incidents?status=${status}&limit=25${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ''}`,
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    refetchInterval: ADMIN_POLL_MS,
  });
  const testEmail = useMutation({
    mutationFn: () => api.post('/api/admin/notifications/test'),
    onSuccess: () => toast.success('Test email sent'),
    onError: (e) => toast.error(errorMessage(e)),
  });

  useEffect(() => {
    document.title = 'Incidents — Project Monitor';
  }, []);

  const items = q.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-semibold text-2xl tracking-[-0.01em]">Incidents</h1>
          <p className="mt-1 text-muted text-sm">Confirmed outages and their email notifications.</p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => testEmail.mutate()}
          disabled={testEmail.isPending || overview.data?.smtp.configured === false}
        >
          <Send /> Send test email
        </Button>
      </div>
      <Tabs value={status} onValueChange={(v) => setStatus(v as Filter)}>
        <TabsList aria-label="Filter incidents">
          <TabsTrigger value="all">All</TabsTrigger>
          <TabsTrigger value="active">Active</TabsTrigger>
          <TabsTrigger value="resolved">Resolved</TabsTrigger>
        </TabsList>
      </Tabs>
      <section className="rounded-xl border border-border bg-surface px-5">
        {q.isPending ? (
          <Skeleton className="my-5 h-32" />
        ) : q.isError ? (
          <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
        ) : items.length === 0 ? (
          <EmptyState
            icon={CircleCheck}
            title={status === 'active' ? 'No active incidents' : 'No incidents yet'}
            hint="Incidents appear here when a project is confirmed down."
          />
        ) : (
          <ul className="divide-y divide-border">
            {items.map((i) => (
              <IncidentRow key={i.id} incident={i} showProject />
            ))}
          </ul>
        )}
      </section>
      {q.hasNextPage ? (
        <div className="flex justify-center">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => q.fetchNextPage()}
            disabled={q.isFetchingNextPage}
          >
            Load more
          </Button>
        </div>
      ) : null}
    </div>
  );
}
