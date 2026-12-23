import { MONITOR_DEFAULTS, MONITOR_LIMITS, STAGE_LABELS, STAGES, type Stage } from '@shared/constants';
import type { AdminProjectDto } from '@shared/types';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { type FormEvent, type ReactNode, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { ErrorState } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/misc';
import { Select } from '@/components/ui/select';
import { ApiError, api, errorMessage } from '@/lib/api';
import { useInvalidateProject, useProject } from './hooks';
import { TechPicker } from './tech-picker';

interface FormState {
  name: string;
  description: string;
  appUrl: string;
  repo: string;
  branch: string;
  publicSlug: string;
  stage: Stage;
  technologyIds: number[];
  checkIntervalS: string;
  timeoutMs: string;
  degradedThresholdMs: string;
  failureThreshold: string;
}

const emptyForm = (): FormState => ({
  name: '',
  description: '',
  appUrl: '',
  repo: '',
  branch: '',
  publicSlug: '',
  stage: 'development',
  technologyIds: [],
  checkIntervalS: String(MONITOR_DEFAULTS.checkIntervalS),
  timeoutMs: String(MONITOR_DEFAULTS.timeoutMs),
  degradedThresholdMs: String(MONITOR_DEFAULTS.degradedThresholdMs),
  failureThreshold: String(MONITOR_DEFAULTS.failureThreshold),
});

const fromProject = (p: AdminProjectDto): FormState => ({
  name: p.nameOverride ?? '',
  description: p.descriptionOverride ?? '',
  appUrl: p.appUrl ?? '',
  repo: p.github ? `${p.github.owner}/${p.github.repo}` : '',
  branch: p.github?.branchOverride ?? '',
  publicSlug: p.publicSlug,
  stage: p.stage,
  technologyIds: p.technologies.map((t) => t.id),
  checkIntervalS: String(p.monitoring.checkIntervalS),
  timeoutMs: String(p.monitoring.timeoutMs),
  degradedThresholdMs: String(p.monitoring.degradedThresholdMs),
  failureThreshold: String(p.monitoring.failureThreshold),
});

const monitoringOf = (f: FormState) => ({
  checkIntervalS: Number(f.checkIntervalS),
  timeoutMs: Number(f.timeoutMs),
  degradedThresholdMs: Number(f.degradedThresholdMs),
  failureThreshold: Number(f.failureThreshold),
});

const sameIds = (a: number[], b: number[]) => a.length === b.length && a.every((v, i) => v === b[i]);

export function ProjectEditorPage() {
  const params = useParams();
  const id = params.id ? Number(params.id) : null;
  return id === null ? <Editor initial={null} /> : <EditExisting id={id} />;
}

function EditExisting({ id }: { id: number }) {
  const project = useProject(id);
  if (project.isPending) return <Skeleton className="h-96 w-full rounded-xl" />;
  if (project.isError)
    return <ErrorState message={errorMessage(project.error)} onRetry={() => project.refetch()} />;
  return <Editor initial={project.data} key={project.data.id} />;
}

function Editor({ initial }: { initial: AdminProjectDto | null }) {
  const navigate = useNavigate();
  const invalidate = useInvalidateProject();
  const [form, setForm] = useState<FormState>(() => (initial ? fromProject(initial) : emptyForm()));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const isNew = initial === null;

  useEffect(() => {
    document.title = `${isNew ? 'New project' : `Edit ${initial.displayName}`} — Project Monitor`;
  }, [isNew, initial]);

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErrors({});
    setFormError(null);
    setSaving(true);
    try {
      let saved: AdminProjectDto;
      if (isNew) {
        saved = await api.post<AdminProjectDto>('/api/admin/projects', {
          nameOverride: form.name,
          descriptionOverride: form.description,
          appUrl: form.appUrl,
          github: form.repo.trim() ? { repo: form.repo.trim(), branchOverride: form.branch } : null,
          stage: form.stage,
          technologyIds: form.technologyIds,
          monitoring: monitoringOf(form),
        });
      } else {
        saved = await api.patch<AdminProjectDto>(`/api/admin/projects/${initial.id}`, {
          nameOverride: form.name,
          descriptionOverride: form.description,
          appUrl: form.appUrl,
          publicSlug: form.publicSlug,
          stage: form.stage,
          monitoring: monitoringOf(form),
        });
        const before = fromProject(initial);
        if (form.repo.trim() !== before.repo || form.branch.trim() !== before.branch) {
          saved = form.repo.trim()
            ? await api.put<AdminProjectDto>(`/api/admin/projects/${initial.id}/github`, {
                repo: form.repo.trim(),
                branchOverride: form.branch,
              })
            : await api.delete<AdminProjectDto>(`/api/admin/projects/${initial.id}/github`);
        }
        if (!sameIds(form.technologyIds, before.technologyIds)) {
          saved = await api.put<AdminProjectDto>(`/api/admin/projects/${initial.id}/technologies`, {
            technologyIds: form.technologyIds,
          });
        }
      }
      invalidate(saved.id);
      toast.success(isNew ? 'Project created' : 'Changes saved');
      navigate(`/admin/projects/${saved.id}`);
    } catch (err) {
      if (err instanceof ApiError && err.fields) {
        const mapped: Record<string, string> = {};
        for (const [k, v] of Object.entries(err.fields)) mapped[k.replace(/^monitoring\./, '')] = v;
        setErrors(mapped);
      }
      setFormError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const back = isNew ? '/admin' : `/admin/projects/${initial.id}`;

  return (
    <form onSubmit={submit} className="grid max-w-3xl gap-6" noValidate>
      <Link
        to={back}
        className="inline-flex w-fit items-center gap-1.5 text-muted text-sm hover:text-foreground"
      >
        <ArrowLeft className="size-4" /> {isNew ? 'Dashboard' : 'Back to project'}
      </Link>
      <h1 className="font-semibold text-2xl tracking-[-0.01em]">
        {isNew ? 'New project' : `Edit ${initial.displayName}`}
      </h1>

      <Section title="Basics" description="Name, description and the URL that will be monitored.">
        <Field
          id="name"
          label="Name"
          error={errors.nameOverride}
          hint={!isNew && initial.github ? 'Leave empty to use the repository name.' : undefined}
        >
          <Input id="name" value={form.name} onChange={(e) => set('name', e.target.value)} maxLength={120} />
        </Field>
        <Field id="description" label="Description" error={errors.descriptionOverride}>
          <Textarea
            id="description"
            rows={3}
            value={form.description}
            onChange={(e) => set('description', e.target.value)}
            maxLength={1000}
          />
        </Field>
        <Field
          id="appUrl"
          label="App URL"
          error={errors.appUrl}
          hint="Checked with an HTTP GET. Leave empty for projects without a live app."
        >
          <Input
            id="appUrl"
            type="url"
            inputMode="url"
            placeholder="https://example.com"
            value={form.appUrl}
            onChange={(e) => set('appUrl', e.target.value)}
          />
        </Field>
        {!isNew ? (
          <Field id="publicSlug" label="Public slug" error={errors.publicSlug} hint="Used in the public URL.">
            <Input
              id="publicSlug"
              value={form.publicSlug}
              onChange={(e) => set('publicSlug', e.target.value)}
            />
          </Field>
        ) : null}
      </Section>

      <Section title="GitHub repository" description="Optional. Used for the last-commit info.">
        <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
          <Field
            id="repo"
            label="Repository"
            error={errors['github.repo'] ?? errors.github}
            hint="owner/repo or a GitHub URL"
          >
            <Input
              id="repo"
              value={form.repo}
              onChange={(e) => set('repo', e.target.value)}
              placeholder="igorjoz/my-app"
            />
          </Field>
          <Field
            id="branch"
            label="Branch"
            error={errors['github.branchOverride']}
            hint="Default branch if empty"
          >
            <Input
              id="branch"
              value={form.branch}
              onChange={(e) => set('branch', e.target.value)}
              disabled={!form.repo.trim()}
            />
          </Field>
        </div>
      </Section>

      <Section title="Stage">
        <Field
          id="stage"
          label="Stage"
          hint={form.stage === 'archived' ? 'Archived projects are not monitored.' : undefined}
        >
          <Select
            id="stage"
            value={form.stage}
            onValueChange={(v) => set('stage', v as Stage)}
            options={STAGES.map((s) => ({ value: s, label: STAGE_LABELS[s] }))}
          />
        </Field>
      </Section>

      <Section title="Stack">
        <TechPicker value={form.technologyIds} onChange={(ids) => set('technologyIds', ids)} />
      </Section>

      <Section title="Monitoring" description="How often and how strictly the app URL is checked.">
        <div className="grid gap-4 sm:grid-cols-2">
          <NumberField
            id="checkIntervalS"
            label="Check interval (s)"
            value={form.checkIntervalS}
            onChange={(v) => set('checkIntervalS', v)}
            limits={MONITOR_LIMITS.checkIntervalS}
            error={errors.checkIntervalS}
          />
          <NumberField
            id="timeoutMs"
            label="Timeout (ms)"
            value={form.timeoutMs}
            onChange={(v) => set('timeoutMs', v)}
            limits={MONITOR_LIMITS.timeoutMs}
            error={errors.timeoutMs}
          />
          <NumberField
            id="degradedThresholdMs"
            label="Degraded above (ms)"
            value={form.degradedThresholdMs}
            onChange={(v) => set('degradedThresholdMs', v)}
            limits={MONITOR_LIMITS.degradedThresholdMs}
            error={errors.degradedThresholdMs}
          />
          <NumberField
            id="failureThreshold"
            label="Failures before down"
            value={form.failureThreshold}
            onChange={(v) => set('failureThreshold', v)}
            limits={MONITOR_LIMITS.failureThreshold}
            error={errors.failureThreshold}
          />
        </div>
      </Section>

      <div className="sticky bottom-0 -mx-4 flex items-center justify-end gap-3 border-border border-t bg-background/95 px-4 py-4 backdrop-blur-sm sm:mx-0 sm:rounded-b-xl">
        <p role="alert" className="mr-auto text-danger text-sm">
          {formError}
        </p>
        <Button variant="secondary" type="button" onClick={() => navigate(back)}>
          Cancel
        </Button>
        <Button type="submit" disabled={saving}>
          {saving ? <Loader2 className="animate-spin" /> : null}
          {isNew ? 'Create project' : 'Save changes'}
        </Button>
      </div>
    </form>
  );
}

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
      </CardHeader>
      <CardContent className="grid gap-4">{children}</CardContent>
    </Card>
  );
}

function Field({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error ? (
        <p className="text-danger text-xs" id={`${id}-error`}>
          {error}
        </p>
      ) : hint ? (
        <p className="text-muted text-xs">{hint}</p>
      ) : null}
    </div>
  );
}

function NumberField({
  id,
  label,
  value,
  onChange,
  limits,
  error,
}: {
  id: string;
  label: string;
  value: string;
  onChange(v: string): void;
  limits: { min: number; max: number };
  error?: string;
}) {
  return (
    <Field id={id} label={label} error={error} hint={`${limits.min}–${limits.max}`}>
      <Input
        id={id}
        type="number"
        inputMode="numeric"
        min={limits.min}
        max={limits.max}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="font-mono tnum"
        aria-invalid={error ? true : undefined}
      />
    </Field>
  );
}
