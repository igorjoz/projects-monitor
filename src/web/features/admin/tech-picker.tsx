import type { SimpleIconHit, TechnologyDto } from '@shared/types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Plus, Search, X } from 'lucide-react';
import { useDeferredValue, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { TechBadge, TechIcon } from '@/components/tech-badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api, errorMessage } from '@/lib/api';
import { qk } from '@/lib/query';
import { cn } from '@/lib/utils';
import { useTechnologies } from './hooks';

export function TechPicker({ value, onChange }: { value: number[]; onChange(ids: number[]): void }) {
  const techs = useTechnologies();
  const [q, setQ] = useState('');
  const [creating, setCreating] = useState(false);
  const byId = useMemo(() => new Map((techs.data ?? []).map((t) => [t.id, t])), [techs.data]);
  const needle = q.trim().toLowerCase();
  const matches = (techs.data ?? [])
    .filter((t) => !needle || t.name.toLowerCase().includes(needle))
    .slice(0, 40);
  const toggle = (id: number) =>
    onChange(value.includes(id) ? value.filter((v) => v !== id) : [...value, id]);

  return (
    <div className="grid gap-3">
      {value.length ? (
        <ul className="flex flex-wrap gap-1.5" aria-label="Selected technologies">
          {value.map((id) => {
            const t = byId.get(id);
            if (!t) return null;
            return (
              <li key={id}>
                <button
                  type="button"
                  onClick={() => toggle(id)}
                  className="inline-flex h-7 items-center gap-1.5 rounded-sm border border-primary/60 bg-primary-subtle px-2 text-xs"
                  aria-label={`Remove ${t.name}`}
                >
                  <TechIcon tech={t} className="text-foreground" />
                  {t.name}
                  <X className="size-3 text-muted" />
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-muted text-sm">No technologies selected.</p>
      )}
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-subtle" />
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search technologies"
          className="pl-8"
          aria-label="Search technologies"
        />
      </div>
      <div className="flex max-h-56 flex-wrap content-start gap-1.5 overflow-y-auto">
        {matches.map((t) => {
          const on = value.includes(t.id);
          return (
            <button
              key={t.id}
              type="button"
              aria-pressed={on}
              onClick={() => toggle(t.id)}
              className={cn(
                'inline-flex h-7 items-center gap-1.5 rounded-sm border px-2 text-xs transition-colors duration-150',
                on ? 'border-primary/60 bg-primary-subtle' : 'border-border hover:border-border-strong',
              )}
            >
              {on ? <Check className="size-3.5 text-primary" /> : <TechIcon tech={t} />}
              {t.name}
            </button>
          );
        })}
        <Button type="button" variant="ghost" size="sm" className="h-7" onClick={() => setCreating(true)}>
          <Plus /> Custom technology
        </Button>
      </div>
      <CreateTechnologyDialog
        open={creating}
        onOpenChange={setCreating}
        initialName={q}
        onCreated={(t) => onChange([...value, t.id])}
      />
    </div>
  );
}

export function CreateTechnologyDialog({
  open,
  onOpenChange,
  initialName = '',
  onCreated,
}: {
  open: boolean;
  onOpenChange(o: boolean): void;
  initialName?: string;
  onCreated?(t: TechnologyDto): void;
}) {
  const qc = useQueryClient();
  const [name, setName] = useState(initialName);
  const [icon, setIcon] = useState<SimpleIconHit | null>(null);
  const [iconQ, setIconQ] = useState('');
  const deferred = useDeferredValue(iconQ.trim());
  const search = useQuery({
    queryKey: qk.iconSearch(deferred),
    queryFn: () =>
      api.get<{ items: SimpleIconHit[] }>(
        `/api/admin/technologies/icon-search?q=${encodeURIComponent(deferred)}`,
      ),
    enabled: open && deferred.length >= 2,
    staleTime: 5 * 60_000,
  });
  const create = useMutation({
    mutationFn: () =>
      api.post<TechnologyDto>('/api/admin/technologies', { name, simpleIconSlug: icon?.slug }),
    onSuccess: (t) => {
      void qc.invalidateQueries({ queryKey: qk.technologies });
      toast.success(`Added ${t.name}`);
      onCreated?.(t);
      onOpenChange(false);
      setName('');
      setIcon(null);
      setIconQ('');
    },
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) setName(initialName);
        onOpenChange(o);
      }}
    >
      <DialogContent>
        <DialogHeader
          title="Add technology"
          description="Add a technology that isn't in the catalog yet, with a Simple Icons glyph or none."
        />
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            create.mutate();
          }}
        >
          <div className="grid gap-1.5">
            <Label htmlFor="tech-name">Name</Label>
            <Input id="tech-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="tech-icon">Icon (Simple Icons, optional)</Label>
            <Input
              id="tech-icon"
              value={iconQ}
              onChange={(e) => setIconQ(e.target.value)}
              placeholder="Search icons, e.g. svelte"
            />
            <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
              {(search.data?.items ?? []).map((h) => (
                <button
                  key={h.slug}
                  type="button"
                  aria-pressed={icon?.slug === h.slug}
                  onClick={() => {
                    const next = icon?.slug === h.slug ? null : h;
                    setIcon(next);
                    if (next && !name.trim()) setName(next.title);
                  }}
                  className={cn(
                    'inline-flex h-7 items-center gap-1.5 rounded-sm border px-2 text-xs',
                    icon?.slug === h.slug ? 'border-primary bg-primary-subtle' : 'border-border',
                  )}
                >
                  <TechIcon tech={{ iconPath: h.path, name: h.title }} />
                  {h.title}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-2 text-sm">
            <span className="text-muted">Preview</span>
            <TechBadge
              tech={{ slug: 'preview', name: name.trim() || 'Technology', iconPath: icon?.path ?? null }}
            />
          </div>
          {create.isError ? <p className="text-danger text-sm">{errorMessage(create.error)}</p> : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!name.trim() || create.isPending}>
              Add technology
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
