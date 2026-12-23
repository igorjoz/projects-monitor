import type { ErrorKind } from '../../shared/constants.js';
import { sanitizeDetail } from './errors.js';

/** Error raised by safeFetch with a classified kind and a short, safe detail message. */
export class FetchFailure extends Error {
  constructor(
    public readonly kind: ErrorKind,
    public readonly detail: string,
    public readonly code?: string,
  ) {
    super(detail);
    this.name = 'FetchFailure';
  }
}

const TIMEOUT_CODES = new Set([
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT',
  'ETIMEDOUT',
  'ESOCKETTIMEDOUT',
]);
const DNS_CODES = new Set(['ENOTFOUND', 'EAI_AGAIN', 'EAI_NONAME', 'ENODATA', 'EAI_FAIL', 'ESERVFAIL']);
const RESET_CODES = new Set(['ECONNRESET', 'EPIPE', 'UND_ERR_SOCKET', 'ECONNABORTED', 'UND_ERR_CLOSED']);
const UNREACHABLE_CODES = new Set(['EHOSTUNREACH', 'ENETUNREACH', 'EHOSTDOWN', 'ENETDOWN']);
const TLS_MESSAGES: Record<string, string> = {
  CERT_HAS_EXPIRED: 'TLS certificate expired',
  CERT_NOT_YET_VALID: 'TLS certificate not yet valid',
  ERR_TLS_CERT_ALTNAME_INVALID: 'TLS certificate does not match the host name',
  DEPTH_ZERO_SELF_SIGNED_CERT: 'Self-signed TLS certificate',
  SELF_SIGNED_CERT_IN_CHAIN: 'Self-signed certificate in chain',
  UNABLE_TO_VERIFY_LEAF_SIGNATURE: 'TLS certificate could not be verified',
  UNABLE_TO_GET_ISSUER_CERT: 'TLS certificate issuer unknown',
  UNABLE_TO_GET_ISSUER_CERT_LOCALLY: 'TLS certificate issuer unknown',
  CERT_REVOKED: 'TLS certificate revoked',
  CERT_UNTRUSTED: 'TLS certificate untrusted',
  ERR_SSL_WRONG_VERSION_NUMBER: 'TLS handshake failed',
};

interface ErrLike {
  name?: string;
  code?: string;
  message?: string;
  cause?: unknown;
}

/** Walks the `cause` chain and returns the errors (outermost first). */
function chain(err: unknown): ErrLike[] {
  const out: ErrLike[] = [];
  let cur: unknown = err;
  for (let i = 0; i < 6 && cur && typeof cur === 'object'; i++) {
    out.push(cur as ErrLike);
    cur = (cur as ErrLike).cause;
  }
  return out;
}

/** Maps any network error to an ErrorKind with a sanitised message (ROADMAP §8.4). */
export function classifyError(err: unknown, timeoutMs?: number): FetchFailure {
  if (err instanceof FetchFailure) return err;
  const errors = chain(err);
  for (const e of errors) {
    const code = e.code ?? '';
    if (e.name === 'TimeoutError' || e.name === 'AbortError' || TIMEOUT_CODES.has(code)) {
      return new FetchFailure(
        'timeout',
        timeoutMs ? `No response within ${timeoutMs} ms` : 'Request timed out',
        code || e.name,
      );
    }
    if (DNS_CODES.has(code)) return new FetchFailure('dns', `DNS lookup failed (${code})`, code);
    if (code in TLS_MESSAGES) return new FetchFailure('tls', TLS_MESSAGES[code]!, code);
    if (code.startsWith('ERR_SSL_') || code.startsWith('ERR_TLS_') || code.startsWith('CERT_')) {
      return new FetchFailure('tls', `TLS error (${code})`, code);
    }
    if (code === 'ECONNREFUSED') return new FetchFailure('connection_refused', 'Connection refused', code);
    if (RESET_CODES.has(code))
      return new FetchFailure('connection_reset', `Connection reset (${code})`, code);
    if (UNREACHABLE_CODES.has(code))
      return new FetchFailure('host_unreachable', `Host unreachable (${code})`, code);
  }
  const first = errors[0];
  return new FetchFailure(
    'unknown',
    sanitizeDetail(first?.code ? `Unexpected error (${first.code})` : 'Unexpected error'),
  );
}
