// SSRF-hardened outbound HTTP (ROADMAP §8.2). Used by monitoring and favicon fetching.
//
// Every hop:
//   1. only http(s), no userinfo
//   2. resolve the host once
//   3. reject if ANY resolved address is non-public
//   4. connect to the vetted address only (pinned lookup → no DNS rebinding)
//   5. redirects are followed manually and each hop is re-validated
// One deadline covers all hops. Bodies are always consumed or destroyed.
import dns from 'node:dns';
import net from 'node:net';
import { performance } from 'node:perf_hooks';
import { Agent, request } from 'undici';
import { classifyError, FetchFailure } from './classify.js';
import { isPublicAddress } from './ip-guard.js';

export interface ResolvedAddress {
  address: string;
  family: 4 | 6;
}

export type Resolver = (hostname: string) => Promise<ResolvedAddress[]>;

export const systemResolver: Resolver = async (hostname) => {
  const res = await dns.promises.lookup(hostname, { all: true, verbatim: true });
  return res.map((r) => ({ address: r.address, family: r.family === 6 ? 6 : 4 }));
};

export const USER_AGENT = 'ProjectMonitor/1.0 (+https://monitor.igorjoz.com)';

export interface SafeFetchOptions {
  timeoutMs: number;
  maxRedirects?: number;
  /** 0 = destroy the body right after headers (monitoring). */
  maxBodyBytes?: number;
  accept?: string;
  /** Dev/test only: skip the public-address check. */
  allowPrivate?: boolean;
  resolver?: Resolver;
  /** Test hook: replaces the public-address policy. */
  isAllowedAddress?: (address: string) => boolean;
}

export interface SafeFetchResult {
  finalUrl: string;
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: Buffer | null;
  /** Time from start until the final response's headers arrived. */
  headersMs: number;
  redirects: number;
  downgradedToHttp: boolean;
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

function parseTarget(raw: string | URL): URL {
  let url: URL;
  try {
    url = typeof raw === 'string' ? new URL(raw) : raw;
  } catch {
    throw new FetchFailure('invalid_url', 'Invalid URL');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new FetchFailure('invalid_url', 'Only http and https URLs are allowed');
  }
  if (url.username || url.password)
    throw new FetchFailure('invalid_url', 'URLs with credentials are not allowed');
  if (!url.hostname || url.hostname.length > 253) throw new FetchFailure('invalid_url', 'Invalid host name');
  return url;
}

/** Resolves and vets a host. Returns the single address the connection will be pinned to. */
export async function resolveVetted(
  hostname: string,
  opts: {
    allowPrivate?: boolean;
    resolver?: Resolver;
    signal?: AbortSignal;
    isAllowedAddress?: (address: string) => boolean;
  },
): Promise<ResolvedAddress> {
  const host = hostname.replace(/^\[|\]$/g, '');
  let addresses: ResolvedAddress[];
  const ipVersion = net.isIP(host);
  if (ipVersion) {
    addresses = [{ address: host, family: ipVersion === 6 ? 6 : 4 }];
  } else {
    const resolver = opts.resolver ?? systemResolver;
    try {
      addresses = await withSignal(resolver(host), opts.signal);
    } catch (err) {
      const failure = classifyError(err);
      if (failure.kind === 'timeout') throw failure;
      throw failure.kind === 'unknown' ? new FetchFailure('dns', 'DNS lookup failed') : failure;
    }
  }
  if (addresses.length === 0) throw new FetchFailure('dns', 'DNS lookup returned no addresses');
  const allowed = opts.isAllowedAddress ?? isPublicAddress;
  if (!opts.allowPrivate && addresses.some((a) => !allowed(a.address))) {
    throw new FetchFailure('blocked_target', 'Target resolves to a non-public address');
  }
  return addresses[0]!;
}

function withSignal<T>(p: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return p;
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
    p.then(
      (v) => {
        signal.removeEventListener('abort', onAbort);
        resolve(v);
      },
      (e) => {
        signal.removeEventListener('abort', onAbort);
        reject(e);
      },
    );
  });
}

type LookupCallback = (
  err: NodeJS.ErrnoException | null,
  address: string | { address: string; family: number }[],
  family?: number,
) => void;

/** A net/tls `lookup` that always answers with the vetted address. */
export function pinnedLookup(vetted: ResolvedAddress) {
  return (_hostname: string, options: { all?: boolean } | number | undefined, cb: LookupCallback) => {
    const all = typeof options === 'object' && options?.all;
    if (all) cb(null, [{ address: vetted.address, family: vetted.family }]);
    else cb(null, vetted.address, vetted.family);
  };
}

async function readLimited(body: AsyncIterable<Buffer> & { destroy(): void }, max: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of body) {
    size += chunk.length;
    if (size > max) {
      body.destroy();
      throw new FetchFailure('body_too_large', `Response larger than ${max} bytes`);
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export async function safeFetch(input: string | URL, opts: SafeFetchOptions): Promise<SafeFetchResult> {
  const maxRedirects = opts.maxRedirects ?? 5;
  const maxBodyBytes = opts.maxBodyBytes ?? 0;
  const signal = AbortSignal.timeout(opts.timeoutMs);
  const started = performance.now();
  let url = parseTarget(input);
  let downgraded = false;

  try {
    for (let hop = 0; hop <= maxRedirects; hop++) {
      const vetted = await resolveVetted(url.hostname, {
        allowPrivate: opts.allowPrivate,
        resolver: opts.resolver,
        signal,
        isAllowedAddress: opts.isAllowedAddress,
      });
      const remaining = Math.max(1, opts.timeoutMs - (performance.now() - started));
      const agent = new Agent({
        connect: { lookup: pinnedLookup(vetted) as never, timeout: remaining },
        keepAliveTimeout: 1,
        keepAliveMaxTimeout: 1,
        pipelining: 0,
        connections: 1,
      });
      try {
        const res = await request(url, {
          method: 'GET',
          dispatcher: agent,
          signal,
          headersTimeout: remaining,
          bodyTimeout: remaining,
          headers: {
            'user-agent': USER_AGENT,
            accept: opts.accept ?? '*/*',
            'accept-encoding': 'identity',
          },
        });
        const location = res.headers.location;
        if (REDIRECT_STATUSES.has(res.statusCode) && location) {
          res.body.destroy();
          if (hop === maxRedirects) {
            throw new FetchFailure('too_many_redirects', `More than ${maxRedirects} redirects`);
          }
          let next: URL;
          try {
            next = new URL(Array.isArray(location) ? location[0]! : location, url);
          } catch {
            throw new FetchFailure('invalid_redirect', 'Redirect to an invalid URL');
          }
          if (next.protocol !== 'http:' && next.protocol !== 'https:') {
            throw new FetchFailure('invalid_redirect', 'Redirect to an unsupported protocol');
          }
          if (next.username || next.password) {
            throw new FetchFailure('invalid_redirect', 'Redirect to a URL with credentials');
          }
          if (url.protocol === 'https:' && next.protocol === 'http:') downgraded = true;
          url = next;
          continue;
        }
        const headersMs = Math.round(performance.now() - started);
        let body: Buffer | null = null;
        if (maxBodyBytes > 0) body = await readLimited(res.body, maxBodyBytes);
        else res.body.destroy();
        return {
          finalUrl: url.toString(),
          status: res.statusCode,
          headers: res.headers,
          body,
          headersMs,
          redirects: hop,
          downgradedToHttp: downgraded,
        };
      } finally {
        agent.destroy().catch(() => {});
      }
    }
    throw new FetchFailure('too_many_redirects', `More than ${maxRedirects} redirects`);
  } catch (err) {
    if (signal.aborted && !(err instanceof FetchFailure && err.kind !== 'unknown')) {
      throw new FetchFailure('timeout', `No response within ${opts.timeoutMs} ms`);
    }
    throw classifyError(err, opts.timeoutMs);
  }
}
