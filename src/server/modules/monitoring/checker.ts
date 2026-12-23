import type { CheckOutcome, ErrorKind } from '../../../shared/constants.js';
import { classifyError } from '../../lib/classify.js';
import { type Resolver, safeFetch } from '../../lib/safe-fetch.js';

export interface CheckResult {
  checkedAt: number;
  outcome: CheckOutcome;
  httpStatus: number | null;
  responseMs: number | null;
  errorKind: ErrorKind | null;
  errorDetail: string | null;
}

export interface CheckOptions {
  timeoutMs: number;
  degradedThresholdMs: number;
  allowPrivate?: boolean;
  resolver?: Resolver;
}

/** One HTTP check (ROADMAP §8.3). Never throws. */
export async function performCheck(url: string, startedAt: number, opts: CheckOptions): Promise<CheckResult> {
  try {
    const res = await safeFetch(url, {
      timeoutMs: opts.timeoutMs,
      maxBodyBytes: 0,
      allowPrivate: opts.allowPrivate,
      resolver: opts.resolver,
    });
    const ok = res.status >= 200 && res.status < 400;
    if (!ok) {
      return {
        checkedAt: startedAt,
        outcome: 'fail',
        httpStatus: res.status,
        responseMs: res.headersMs,
        errorKind: 'http_status',
        errorDetail: `HTTP ${res.status}`,
      };
    }
    return {
      checkedAt: startedAt,
      outcome: res.headersMs > opts.degradedThresholdMs ? 'slow' : 'up',
      httpStatus: res.status,
      responseMs: res.headersMs,
      errorKind: null,
      errorDetail: null,
    };
  } catch (err) {
    const f = classifyError(err, opts.timeoutMs);
    return {
      checkedAt: startedAt,
      outcome: 'fail',
      httpStatus: null,
      responseMs: null,
      errorKind: f.kind,
      errorDetail: f.detail,
    };
  }
}
