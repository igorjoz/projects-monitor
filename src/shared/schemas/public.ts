// Public DTOs (ROADMAP §5.2, §7.1). Every object is strict: an unexpected key fails parsing in tests,
// and the Fastify response schemas generated from these drop it at serialisation.
// Every optional field is omitted (never null) when hidden, so a hidden field and a missing value
// look the same.
import { z } from 'zod';
import { MONITOR_STATUSES, RANGES, SEGMENT_STATES, STAGES } from '../constants.js';

/** Uptime bar states on public routes: the segment states plus `before` (ends before the first check). */
export const PUBLIC_BAR_STATES = [...SEGMENT_STATES, 'before'] as const;
export type PublicBarState = (typeof PUBLIC_BAR_STATES)[number];

const ms = z.number().int();

export const publicTechnology = z
  .object({
    slug: z.string(),
    name: z.string(),
    iconPath: z.string().optional(),
    hex: z.string().optional(),
  })
  .strict();
export type PublicTechnology = z.infer<typeof publicTechnology>;

/**
 * Exactly one of `url` / `initials`. One object rather than a union: with `anyOf`, the response
 * serialiser rejects (500) instead of dropping an unexpected key.
 */
export const publicLogo = z
  .object({ url: z.string().optional(), initials: z.string().optional() })
  .strict()
  .refine((l) => (l.url === undefined) !== (l.initials === undefined), 'Exactly one of url / initials.');
export type PublicLogo = z.infer<typeof publicLogo>;

export const publicProjectCard = z
  .object({
    slug: z.string(),
    name: z.string().optional(), // show_name
    description: z.string().optional(), // show_description
    logo: publicLogo.optional(), // show_logo (initials only when the name is shown)
    appUrl: z.string().optional(), // show_app_url
    stage: z.enum(STAGES).optional(), // show_stage
    technologies: z.array(publicTechnology).optional(), // show_stack
    status: z.enum(MONITOR_STATUSES).optional(), // show_status
    uptime30d: z.number().nullable().optional(), // show_uptime; null = no data
    /** 30 daily states, oldest first, for the mini uptime bar (show_uptime). */
    uptimeDays: z.array(z.enum(PUBLIC_BAR_STATES)).optional(),
    lastResponseMs: ms.nullable().optional(), // show_response_time
    lastCommitAt: ms.optional(), // show_last_commit_time
    lastCommitMessage: z.string().optional(), // show_last_commit_message
    repoUrl: z.string().optional(), // show_repo_link && the repository is public
  })
  .strict();
export type PublicProjectCard = z.infer<typeof publicProjectCard>;

export const publicProjectDetail = publicProjectCard
  .extend({
    uptime: z
      .object({ '24h': z.number().nullable(), '7d': z.number().nullable(), '30d': z.number().nullable() })
      .strict()
      .optional(),
    responseStats24h: z
      .object({ avgMs: ms.nullable(), minMs: ms.nullable(), maxMs: ms.nullable() })
      .strict()
      .optional(),
  })
  .strict();
export type PublicProjectDetail = z.infer<typeof publicProjectDetail>;

export const publicUptime = z
  .object({
    range: z.enum(RANGES),
    percent: z.number().nullable(),
    coverage: z.number(),
    segments: z.array(z.object({ start: ms, end: ms, state: z.enum(PUBLIC_BAR_STATES) }).strict()),
  })
  .strict();
export type PublicUptime = z.infer<typeof publicUptime>;

export const publicResponseSeries = z
  .object({
    range: z.enum(RANGES),
    points: z.array(z.object({ t: ms, avgMs: ms.nullable() }).strict()),
  })
  .strict();
export type PublicResponseSeries = z.infer<typeof publicResponseSeries>;

export const publicStats = z
  .object({
    projectCount: z.number().int(),
    byStage: z.object(Object.fromEntries(STAGES.map((s) => [s, z.number().int().optional()]))).strict(),
    technologyCount: z.number().int(),
    statusCounts: z
      .object({ operational: z.number().int(), degraded: z.number().int(), down: z.number().int() })
      .strict()
      .optional(),
    lastCommitAt: ms.optional(),
  })
  .strict();
export type PublicStats = Omit<z.infer<typeof publicStats>, 'byStage'> & {
  byStage: Partial<Record<(typeof STAGES)[number], number>>;
};

export const publicProjectList = z.object({ items: z.array(publicProjectCard) }).strict();
export const publicTechnologyList = z.object({ items: z.array(publicTechnology) }).strict();

/** Fastify response schema (JSON Schema draft-07) for a public DTO. */
export function responseSchema(schema: z.ZodType): Record<string, unknown> {
  const { $schema: _ignored, ...json } = z.toJSONSchema(schema, { target: 'draft-7' }) as Record<
    string,
    unknown
  >;
  return json;
}
