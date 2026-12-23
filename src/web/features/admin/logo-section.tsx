import { LOGO_MODE_LABELS, type LogoMode } from '@shared/constants';
import type { AdminProjectDto } from '@shared/types';
import { ImageUp, Loader2, RefreshCw, Trash2 } from 'lucide-react';
import { type DragEvent, useRef, useState } from 'react';
import { LogoAvatar } from '@/components/logo-avatar';
import { RelativeTime } from '@/components/relative-time';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { useLogoActions } from './hooks';

export const MAX_LOGO_BYTES = 1024 * 1024;
const ACCEPT = 'image/png,image/jpeg,image/webp,image/gif,image/svg+xml';

/** What the current mode actually shows, in words. */
function showing(p: AdminProjectDto): string {
  const { logo } = p;
  if (!logo.url) return 'Initials';
  if (logo.upload && logo.url === logo.upload.url) return 'Uploaded logo';
  return 'Favicon';
}

/** Editor section 03 (DESIGN §10.4). Logo changes apply immediately, not on "Save changes". */
export function LogoSection({ project: p }: { project: AdminProjectDto }) {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { upload, refetch, remove, setMode } = useLogoActions(p.id);
  const busy = upload.isPending || refetch.isPending || remove.isPending || setMode.isPending;

  const send = (file: File | undefined) => {
    setError(null);
    if (!file) return;
    if (file.size > MAX_LOGO_BYTES) {
      setError('The file is larger than 1 MB.');
      return;
    }
    upload.mutate(file, { onError: (e) => setError(e.message) });
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (!busy) send(e.dataTransfer.files[0]);
  };

  const modes: LogoMode[] = [
    'auto',
    ...(p.logo.upload ? (['upload'] as const) : []),
    ...(p.logo.favicon ? (['favicon'] as const) : []),
    'initials',
  ];

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center gap-4">
        <LogoAvatar name={p.displayName} seed={p.publicSlug} src={p.logo.url} size={72} />
        <LogoAvatar name={p.displayName} seed={p.publicSlug} src={p.logo.url} size={32} />
        <div className="grid min-w-48 flex-1 gap-1.5">
          <Label htmlFor="logoMode">Logo source</Label>
          <Select
            id="logoMode"
            value={p.logo.mode}
            onValueChange={(v) => setMode.mutate(v as LogoMode)}
            options={modes.map((m) => ({ value: m, label: LOGO_MODE_LABELS[m] }))}
            disabled={busy}
          />
          <p className="text-muted text-xs">
            Showing: {showing(p)}
            {p.logo.mode === 'auto' ? ' · Auto uses the upload, then the favicon, then initials.' : null}
          </p>
        </div>
      </div>

      {/* biome-ignore lint/a11y/noStaticElementInteractions: drop target; the button inside is the keyboard path */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cn(
          'grid justify-items-center gap-1 rounded-lg border border-dashed px-4 py-6 text-center transition-colors duration-150',
          dragging ? 'border-primary bg-primary-subtle' : 'border-border-strong bg-surface-sunken',
        )}
      >
        {upload.isPending ? (
          <Loader2 className="size-5 animate-spin text-muted" aria-hidden />
        ) : (
          <ImageUp className="size-5 text-muted" aria-hidden />
        )}
        <p className="text-sm">
          Drop an image here, or{' '}
          <Button variant="link" onClick={() => input.current?.click()} disabled={busy}>
            choose a file
          </Button>
        </p>
        <p className="text-muted text-xs">PNG, JPG, WebP, GIF or SVG · max 1 MB</p>
        <input
          ref={input}
          type="file"
          accept={ACCEPT}
          className="sr-only"
          tabIndex={-1}
          aria-label="Upload a logo"
          onChange={(e) => {
            send(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      </div>
      {error ? (
        <p role="alert" className="-mt-3 text-danger text-xs">
          {error}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="secondary"
          size="sm"
          onClick={() => refetch.mutate()}
          disabled={busy || !p.appUrl}
          title={p.appUrl ? undefined : 'Add an app URL to fetch its favicon.'}
        >
          {refetch.isPending ? <Loader2 className="animate-spin" /> : <RefreshCw />}
          Re-fetch favicon
        </Button>
        {p.logo.upload ? (
          <Button variant="ghost" size="sm" onClick={() => remove.mutate()} disabled={busy}>
            <Trash2 /> Remove upload
          </Button>
        ) : null}
        <p className="ml-auto text-muted text-xs">
          {!p.appUrl ? (
            'Add an app URL to fetch a favicon.'
          ) : p.logo.favicon ? (
            <>
              Favicon fetched <RelativeTime t={p.logo.favicon.createdAt} />
            </>
          ) : (
            'No favicon found yet.'
          )}
        </p>
      </div>
      <p className="text-subtle text-xs">Logo changes are saved immediately.</p>
    </div>
  );
}
