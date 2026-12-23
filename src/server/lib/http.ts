import type { z } from 'zod';
import { AppError } from './errors.js';

/** Validates input with Zod; throws a 400 AppError with per-field messages. */
export function parse<S extends z.ZodType>(schema: S, data: unknown): z.output<S> {
  const res = schema.safeParse(data);
  if (res.success) return res.data;
  const fields: Record<string, string> = {};
  for (const issue of res.error.issues) {
    const key = issue.path.join('.') || '_';
    fields[key] ??= issue.message;
  }
  const first = res.error.issues[0];
  throw new AppError(400, 'validation_error', first?.message ?? 'Invalid request.', fields);
}
