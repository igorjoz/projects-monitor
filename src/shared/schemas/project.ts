import { z } from 'zod';
import {
  ADMIN_PROJECT_SORTS,
  LOGO_MODES,
  MONITOR_LIMITS,
  MONITOR_STATUSES,
  PROJECT_VISIBILITIES,
  STAGES,
  VISIBILITY_FIELDS,
  type VisibilityField,
} from '../constants.js';
import { normalizeAppUrl, parseGithubRepo, SLUG_PATTERN } from '../url.js';

/** Empty string → null; trims. */
const optionalText = (max: number) =>
  z
    .string()
    .max(max)
    .transform((v) => {
      const t = v.trim();
      return t === '' ? null : t;
    })
    .nullable();

export const appUrlInput = z
  .string()
  .max(2048)
  .transform((v, ctx) => {
    if (v.trim() === '') return null;
    const n = normalizeAppUrl(v);
    if (!n) {
      ctx.addIssue({ code: 'custom', message: 'Enter an absolute http(s) URL without credentials.' });
      return z.NEVER;
    }
    return n;
  })
  .nullable();

export const githubRepoInput = z
  .object({
    repo: z.string().min(1).max(300),
    branchOverride: optionalText(255).optional(),
  })
  .transform((v, ctx) => {
    const parsed = parseGithubRepo(v.repo);
    if (!parsed) {
      ctx.addIssue({ code: 'custom', path: ['repo'], message: 'Use owner/repo or a GitHub URL.' });
      return z.NEVER;
    }
    return { ...parsed, branchOverride: v.branchOverride ?? null };
  });

const intIn = (r: { min: number; max: number }) => z.number().int().min(r.min).max(r.max);

export const monitoringConfigInput = z.object({
  checkIntervalS: intIn(MONITOR_LIMITS.checkIntervalS),
  timeoutMs: intIn(MONITOR_LIMITS.timeoutMs),
  degradedThresholdMs: intIn(MONITOR_LIMITS.degradedThresholdMs),
  failureThreshold: intIn(MONITOR_LIMITS.failureThreshold),
});

export const projectCreateBody = z
  .object({
    nameOverride: optionalText(120).optional(),
    descriptionOverride: optionalText(1000).optional(),
    appUrl: appUrlInput.optional(),
    github: githubRepoInput.nullable().optional(),
    stage: z.enum(STAGES).optional(),
    technologyIds: z.array(z.number().int().positive()).max(30).optional(),
    publicSlug: z.string().regex(SLUG_PATTERN, 'Lowercase letters, digits and dashes.').optional(),
    monitoring: monitoringConfigInput.partial().optional(),
  })
  .refine((v) => Boolean(v.nameOverride || v.appUrl || v.github), {
    message: 'Provide a name, an app URL or a GitHub repository.',
    path: ['nameOverride'],
  });
export type ProjectCreateBody = z.input<typeof projectCreateBody>;

export const projectPatchBody = z
  .object({
    nameOverride: optionalText(120),
    descriptionOverride: optionalText(1000),
    appUrl: appUrlInput,
    publicSlug: z.string().regex(SLUG_PATTERN, 'Lowercase letters, digits and dashes.'),
    stage: z.enum(STAGES),
    sortOrder: z.number().int().min(-10_000).max(10_000),
    monitoring: monitoringConfigInput.partial(),
  })
  .partial();
export type ProjectPatchBody = z.input<typeof projectPatchBody>;

export const projectGithubBody = githubRepoInput;

export const projectTechnologiesBody = z.object({
  technologyIds: z.array(z.number().int().positive()).max(30),
});

/** A comma-separated list of enum values: `?status=down,degraded`. Empty → no filter. */
const csvOf = <T extends readonly [string, ...string[]]>(values: T) =>
  z
    .string()
    .max(500)
    .transform((v) =>
      v
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean),
    )
    .pipe(z.array(z.enum(values)).max(values.length))
    .optional();

/** `GET /api/admin/projects` (ROADMAP §5.4). Filtering and sorting happen on the server. */
export const projectListQuery = z.object({
  q: z.string().max(100).optional(),
  stage: csvOf(STAGES),
  status: csvOf(MONITOR_STATUSES),
  visibility: csvOf(PROJECT_VISIBILITIES),
  /** Technology slugs; a project must use every one of them. */
  tech: z
    .string()
    .max(1000)
    .transform((v) =>
      v
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean),
    )
    .pipe(z.array(z.string().max(100)).max(30))
    .optional(),
  sort: z.enum(ADMIN_PROJECT_SORTS).optional(),
  includeArchived: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});
export type ProjectListQuery = z.infer<typeof projectListQuery>;

export const technologyCreateBody = z.object({
  name: z.string().trim().min(1).max(60),
  slug: z.string().regex(SLUG_PATTERN).optional(),
  simpleIconSlug: z.string().max(100).optional(),
});

export const technologyPatchBody = z
  .object({
    name: z.string().trim().min(1).max(60),
    simpleIconSlug: z.string().max(100).nullable(),
  })
  .partial();

export const projectLogoModeBody = z.object({ logoMode: z.enum(LOGO_MODES) });

/** `PUT /projects/:id/visibility`: the master switch and any of the show_* flags (ROADMAP §5.4). */
export const visibilityBody = z
  .object({
    isPublic: z.boolean(),
    ...(Object.fromEntries(VISIBILITY_FIELDS.map((f) => [f, z.boolean()])) as Record<
      VisibilityField,
      z.ZodBoolean
    >),
  })
  .partial()
  .strict();
export type VisibilityBody = z.infer<typeof visibilityBody>;

/** `POST /projects/:id/public-preview`: unsaved flags and overrides. Nothing is persisted (§7.2). */
export const publicPreviewBody = visibilityBody
  .extend({ nameOverride: optionalText(120), descriptionOverride: optionalText(1000) })
  .partial()
  .strict();
