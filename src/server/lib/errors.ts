/** Application error with a stable code and an HTTP status. Messages are safe to show. */
export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly fields?: Record<string, string>,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const notFound = () => new AppError(404, 'not_found', 'Not found.');
export const badRequest = (message: string, fields?: Record<string, string>) =>
  new AppError(400, 'validation_error', message, fields);
export const conflict = (message: string, fields?: Record<string, string>) =>
  new AppError(409, 'conflict', message, fields);
export const tooManyRequests = (message = 'Too many requests. Try again shortly.') =>
  new AppError(429, 'too_many_requests', message);

/** Truncates and strips control characters from an error message for storage/logging. */
export function sanitizeDetail(input: unknown, max = 200): string {
  const s = typeof input === 'string' ? input : input instanceof Error ? input.message : String(input);
  let out = '';
  for (const ch of s) {
    const code = ch.codePointAt(0)!;
    out += code < 0x20 || code === 0x7f ? ' ' : ch;
  }
  return out.replace(/\s+/g, ' ').trim().slice(0, max);
}
