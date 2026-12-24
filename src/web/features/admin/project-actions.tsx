import { STAGE_LABELS, STAGES, type Stage } from '@shared/constants';
import type { AdminProjectDto } from '@shared/types';
import {
  ArrowRight,
  EllipsisVertical,
  ExternalLink,
  GitBranch,
  Pause,
  Pencil,
  Play,
  SlidersHorizontal,
} from 'lucide-react';
import { useId } from 'react';
import { Link, useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/menu';
import { Select } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { usePauseResume, useQuickEdit, useSyncNow } from './hooks';

const STAGE_OPTIONS = STAGES.map((s) => ({ value: s, label: STAGE_LABELS[s] }));

/**
 * Quick edit (DESIGN §10.3): stage, the public switch and the monitoring switch, without leaving
 * the dashboard. Everything else lives in the full editor.
 */
export function QuickEditPopover({
  project: p,
  labelled,
  className,
}: {
  project: AdminProjectDto;
  /** A text button ("Quick edit") instead of the icon button. */
  labelled?: boolean;
  className?: string;
}) {
  const id = useId();
  const edit = useQuickEdit();
  const pauseResume = usePauseResume();
  const monitored = p.appUrl !== null;
  const archived = p.stage === 'archived';
  const busy = edit.isPending || pauseResume.isPending;
  const monitoringHint = !monitored
    ? 'Add an app URL to monitor this project.'
    : archived
      ? 'Archived projects are not monitored.'
      : null;

  return (
    <Popover>
      <PopoverTrigger asChild>
        {labelled ? (
          <Button variant="secondary" size="sm" className={className}>
            <SlidersHorizontal /> Quick edit
          </Button>
        ) : (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Quick edit ${p.displayName}`}
            className={className}
          >
            <SlidersHorizontal />
          </Button>
        )}
      </PopoverTrigger>
      <PopoverContent align="end" className="grid w-72 gap-4">
        <p className="truncate font-semibold text-sm">{p.displayName}</p>
        <div className="grid gap-1.5">
          <Label htmlFor={`${id}-stage`}>Stage</Label>
          <Select
            id={`${id}-stage`}
            value={p.stage}
            options={STAGE_OPTIONS}
            disabled={busy}
            onValueChange={(v) => {
              if (v !== p.stage) edit.mutate({ id: p.id, change: { stage: v as Stage } });
            }}
          />
          {archived ? null : (
            <p className="text-subtle text-xs">Archiving pauses monitoring and hides the project.</p>
          )}
        </div>
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor={`${id}-public`}>Public</Label>
          <Switch
            id={`${id}-public`}
            checked={p.isPublic}
            disabled={busy}
            onCheckedChange={(on) => edit.mutate({ id: p.id, change: { isPublic: on } })}
          />
        </div>
        <div className="grid gap-1">
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor={`${id}-monitoring`}>Monitoring</Label>
            <Switch
              id={`${id}-monitoring`}
              checked={monitored && !archived && p.monitor.status !== 'paused'}
              disabled={busy || !monitored || archived}
              onCheckedChange={(on) => pauseResume.mutate({ id: p.id, action: on ? 'resume' : 'pause' })}
            />
          </div>
          {monitoringHint ? <p className="text-subtle text-xs">{monitoringHint}</p> : null}
        </div>
        <Link
          to={`/admin/projects/${p.id}/edit`}
          className="inline-flex items-center gap-1 justify-self-start text-primary text-sm hover:underline"
        >
          Open full editor <ArrowRight className="size-3.5" aria-hidden />
        </Link>
      </PopoverContent>
    </Popover>
  );
}

/** The "⋯" menu shared by the dashboard card and table row. */
export function ProjectActionsMenu({ project: p }: { project: AdminProjectDto }) {
  const navigate = useNavigate();
  const pauseResume = usePauseResume();
  const sync = useSyncNow();
  const gh = p.github;
  const monitored = p.monitor.status !== 'not_monitored';
  const paused = p.monitor.status === 'paused';
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${p.displayName}`}>
          <EllipsisVertical />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => navigate(`/admin/projects/${p.id}/edit`)}>
          <Pencil /> Edit
        </DropdownMenuItem>
        {monitored ? (
          <DropdownMenuItem
            onSelect={() => pauseResume.mutate({ id: p.id, action: paused ? 'resume' : 'pause' })}
            disabled={p.stage === 'archived'}
          >
            {paused ? <Play /> : <Pause />} {paused ? 'Resume monitoring' : 'Pause monitoring'}
          </DropdownMenuItem>
        ) : null}
        {gh ? (
          <DropdownMenuItem onSelect={() => sync.mutate(p.id)} disabled={sync.isPending}>
            <GitBranch /> Sync GitHub
          </DropdownMenuItem>
        ) : null}
        {p.appUrl ? (
          <DropdownMenuItem onSelect={() => window.open(p.appUrl!, '_blank', 'noopener,noreferrer')}>
            <ExternalLink /> Open app
          </DropdownMenuItem>
        ) : null}
        {gh?.htmlUrl ? (
          <DropdownMenuItem onSelect={() => window.open(gh.htmlUrl!, '_blank', 'noopener,noreferrer')}>
            <ExternalLink /> Open repo
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
