import type { TechnologyDto } from '@shared/types';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { ErrorState } from '@/components/states';
import { TechIcon } from '@/components/tech-badge';
import { Button } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogTrigger,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/misc';
import { Table, TBody, Td, THead, Th, Tr } from '@/components/ui/table';
import { api, errorMessage } from '@/lib/api';
import { qk } from '@/lib/query';
import { useTechnologies } from './hooks';
import { CreateTechnologyDialog } from './tech-picker';

export function TechnologiesPage() {
  const techs = useTechnologies();
  const [creating, setCreating] = useState(false);
  const qc = useQueryClient();
  const del = useMutation({
    mutationFn: (t: TechnologyDto) => api.delete(`/api/admin/technologies/${t.id}`),
    onSuccess: (_r, t) => {
      toast.success(`Deleted ${t.name}`);
      void qc.invalidateQueries({ queryKey: qk.technologies });
      void qc.invalidateQueries({ queryKey: qk.projectsAll });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  useEffect(() => {
    document.title = 'Technologies — Project Monitor';
  }, []);

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-semibold text-2xl tracking-[-0.01em]">Technologies</h1>
          <p className="mt-1 text-muted text-sm">The catalog used for project stacks.</p>
        </div>
        <Button size="sm" onClick={() => setCreating(true)}>
          <Plus /> Add technology
        </Button>
      </div>
      {techs.isPending ? (
        <Skeleton className="h-64" />
      ) : techs.isError ? (
        <ErrorState message={errorMessage(techs.error)} onRetry={() => techs.refetch()} />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-surface">
          <Table>
            <THead>
              <Tr>
                <Th>Technology</Th>
                <Th>Slug</Th>
                <Th className="hidden sm:table-cell">Source</Th>
                <Th className="text-right">Used by</Th>
                <Th className="w-12">
                  <span className="sr-only">Actions</span>
                </Th>
              </Tr>
            </THead>
            <TBody>
              {techs.data.map((t) => (
                <Tr key={t.id}>
                  <Td>
                    <span className="inline-flex items-center gap-2">
                      <TechIcon tech={t} className="size-4" />
                      {t.name}
                    </span>
                  </Td>
                  <Td className="font-mono text-subtle text-xs">{t.slug}</Td>
                  <Td className="hidden text-muted text-xs sm:table-cell">
                    {t.isCustom ? 'Custom' : 'Catalog'}
                  </Td>
                  <Td className="text-right font-mono text-xs tnum">{t.usageCount ?? 0}</Td>
                  <Td>
                    {t.isCustom ? (
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button variant="ghost" size="icon-sm" aria-label={`Delete ${t.name}`}>
                            <Trash2 />
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent
                          title={`Delete ${t.name}?`}
                          description={
                            t.usageCount
                              ? `It will be removed from ${t.usageCount} project${t.usageCount === 1 ? '' : 's'}.`
                              : 'It is not used by any project.'
                          }
                        >
                          <div className="flex justify-end gap-2">
                            <AlertDialogCancel asChild>
                              <Button variant="secondary">Cancel</Button>
                            </AlertDialogCancel>
                            <AlertDialogAction asChild>
                              <Button variant="destructive" onClick={() => del.mutate(t)}>
                                Delete
                              </Button>
                            </AlertDialogAction>
                          </div>
                        </AlertDialogContent>
                      </AlertDialog>
                    ) : null}
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        </div>
      )}
      <CreateTechnologyDialog open={creating} onOpenChange={setCreating} />
    </div>
  );
}
