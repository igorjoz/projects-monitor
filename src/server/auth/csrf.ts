import crypto from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import { AppError } from '../lib/errors.js';

export const CSRF_HEADER = 'x-csrf-token';

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

const csrfError = () => new AppError(403, 'csrf_failed', 'Request rejected. Reload the page and try again.');

/** Origin (or Referer fallback) must equal APP_ORIGIN. A missing origin is rejected. */
export function assertSameOrigin(req: FastifyRequest, appOrigin: string) {
  const origin = req.headers.origin;
  if (typeof origin === 'string' && origin !== 'null') {
    if (origin !== appOrigin) throw csrfError();
    return;
  }
  const referer = req.headers.referer;
  if (typeof referer === 'string') {
    try {
      if (new URL(referer).origin === appOrigin) return;
    } catch {
      // fall through
    }
  }
  throw csrfError();
}

export function assertCsrfToken(req: FastifyRequest, expected: string) {
  const got = req.headers[CSRF_HEADER];
  if (typeof got !== 'string' || !safeEqual(got, expected)) throw csrfError();
}

export const isMutating = (method: string) => !['GET', 'HEAD', 'OPTIONS'].includes(method);
