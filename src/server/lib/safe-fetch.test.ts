import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FetchFailure } from './classify.js';
import { type Resolver, resolveVetted, safeFetch } from './safe-fetch.js';

let server: http.Server;
let tlsServer: https.Server;
let base: string;
let tlsPort: number;
let openSockets = 0;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const u = new URL(req.url!, 'http://x');
    switch (u.pathname) {
      case '/ok':
        return res.end('hello world');
      case '/big':
        return res.end('x'.repeat(10_000));
      case '/503':
        res.statusCode = 503;
        return res.end('down');
      case '/slow':
        return setTimeout(() => res.end('late'), 300);
      case '/hang':
        return; // never responds
      case '/redirect': {
        const n = Number(u.searchParams.get('n') ?? 1);
        res.writeHead(302, { location: n > 1 ? `/redirect?n=${n - 1}` : '/ok' });
        return res.end();
      }
      case '/loop':
        res.writeHead(302, { location: '/loop' });
        return res.end();
      case '/to-private':
        res.writeHead(302, { location: 'http://10.0.0.1/' });
        return res.end();
      case '/to-ftp':
        res.writeHead(302, { location: 'ftp://example.com/' });
        return res.end();
      case '/reset':
        return req.socket.destroy();
      default:
        res.statusCode = 404;
        return res.end();
    }
  });
  server.on('connection', (s) => {
    openSockets++;
    s.on('close', () => openSockets--);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-tls-'));
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-days',
      '1',
      '-subj',
      '/CN=localhost',
      '-keyout',
      path.join(dir, 'key.pem'),
      '-out',
      path.join(dir, 'cert.pem'),
    ],
    { stdio: 'ignore' },
  );
  tlsServer = https.createServer(
    { key: fs.readFileSync(path.join(dir, 'key.pem')), cert: fs.readFileSync(path.join(dir, 'cert.pem')) },
    (_req, res) => res.end('secure'),
  );
  await new Promise<void>((r) => tlsServer.listen(0, '127.0.0.1', r));
  tlsPort = (tlsServer.address() as AddressInfo).port;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  await new Promise((r) => tlsServer.close(r));
});

const local = { allowPrivate: true, timeoutMs: 2000 };

async function failure(p: Promise<unknown>): Promise<FetchFailure> {
  try {
    await p;
  } catch (e) {
    if (e instanceof FetchFailure) return e;
    throw e;
  }
  throw new Error('expected failure');
}

describe('safeFetch', () => {
  it('fetches and measures time to headers', async () => {
    const r = await safeFetch(`${base}/ok`, { ...local, maxBodyBytes: 1000 });
    expect(r.status).toBe(200);
    expect(r.body?.toString()).toBe('hello world');
    expect(r.headersMs).toBeGreaterThanOrEqual(0);
  });

  it('destroys the body when maxBodyBytes is 0', async () => {
    const r = await safeFetch(`${base}/big`, local);
    expect(r.body).toBeNull();
  });

  it('enforces maxBodyBytes', async () => {
    expect((await failure(safeFetch(`${base}/big`, { ...local, maxBodyBytes: 100 }))).kind).toBe(
      'body_too_large',
    );
  });

  it('returns non-2xx statuses without throwing', async () => {
    expect((await safeFetch(`${base}/503`, local)).status).toBe(503);
  });

  it('follows redirects, re-validating each hop', async () => {
    const r = await safeFetch(`${base}/redirect?n=3`, local);
    expect(r.status).toBe(200);
    expect(r.redirects).toBe(3);
    expect(r.finalUrl).toBe(`${base}/ok`);
  });

  it('stops after 5 redirects', async () => {
    expect((await failure(safeFetch(`${base}/loop`, local))).kind).toBe('too_many_redirects');
  });

  it('rejects redirects to unsupported protocols', async () => {
    expect((await failure(safeFetch(`${base}/to-ftp`, local))).kind).toBe('invalid_redirect');
  });

  it('times out on a hanging server', async () => {
    const f = await failure(safeFetch(`${base}/hang`, { ...local, timeoutMs: 300 }));
    expect(f.kind).toBe('timeout');
    expect(f.detail).toBe('No response within 300 ms');
  });

  it('classifies a connection reset', async () => {
    expect((await failure(safeFetch(`${base}/reset`, local))).kind).toBe('connection_reset');
  });

  it('classifies a refused connection', async () => {
    const closed = http.createServer();
    await new Promise<void>((r) => closed.listen(0, '127.0.0.1', r));
    const port = (closed.address() as AddressInfo).port;
    await new Promise((r) => closed.close(r));
    expect((await failure(safeFetch(`http://127.0.0.1:${port}/`, local))).kind).toBe('connection_refused');
  });

  it('classifies a self-signed certificate as tls', async () => {
    const f = await failure(safeFetch(`https://localhost:${tlsPort}/`, local));
    expect(f.kind).toBe('tls');
    expect(f.detail).toMatch(/self-signed/i);
  });

  it('classifies DNS failures', async () => {
    const resolver: Resolver = async () => {
      throw Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' });
    };
    expect((await failure(safeFetch('https://nope.invalid/', { timeoutMs: 1000, resolver }))).kind).toBe(
      'dns',
    );
  });

  it('rejects non-http protocols and credentials', async () => {
    expect((await failure(safeFetch('file:///etc/passwd', local))).kind).toBe('invalid_url');
    expect((await failure(safeFetch('http://user:pw@example.com/', local))).kind).toBe('invalid_url');
  });

  it('leaves no sockets open', async () => {
    for (let i = 0; i < 20; i++) await safeFetch(`${base}/big`, local);
    await new Promise((r) => setTimeout(r, 50));
    expect(openSockets).toBe(0);
  });
});

describe('SSRF guard', () => {
  const guarded = { timeoutMs: 2000 };

  it('blocks private IP literals', async () => {
    expect((await failure(safeFetch(`${base}/ok`, guarded))).kind).toBe('blocked_target');
    expect((await failure(safeFetch('http://[::1]/', guarded))).kind).toBe('blocked_target');
    expect((await failure(safeFetch('http://169.254.169.254/latest/meta-data', guarded))).kind).toBe(
      'blocked_target',
    );
  });

  it('blocks hosts that resolve to private addresses (any of them)', async () => {
    const resolver: Resolver = async () => [
      { address: '8.8.8.8', family: 4 },
      { address: '10.1.2.3', family: 4 },
    ];
    expect((await failure(safeFetch('http://internal.example/', { ...guarded, resolver }))).kind).toBe(
      'blocked_target',
    );
  });

  it('blocks a redirect hop to a private address', async () => {
    // Policy allows only the local test server; the redirect target 10.0.0.1 must be rejected at its hop.
    const isAllowedAddress = (a: string) => a === '127.0.0.1';
    const f = await failure(safeFetch(`${base}/to-private`, { timeoutMs: 2000, isAllowedAddress }));
    expect(f.kind).toBe('blocked_target');
    const ok = await safeFetch(`${base}/redirect?n=2`, { timeoutMs: 2000, isAllowedAddress });
    expect(ok.status).toBe(200);
  });

  it('pins the connection to the vetted address (DNS rebinding)', async () => {
    // The resolver would answer differently on a second lookup; safeFetch must only ask once per hop
    // and connect to the first answer. app.test does not exist in system DNS, so success proves pinning.
    let calls = 0;
    const resolver: Resolver = async () => {
      calls++;
      return calls === 1 ? [{ address: '127.0.0.1', family: 4 }] : [{ address: '10.9.9.9', family: 4 }];
    };
    const port = new URL(base).port;
    const r = await safeFetch(`http://app.test:${port}/ok`, { ...local, resolver, maxBodyBytes: 100 });
    expect(r.body?.toString()).toBe('hello world');
    expect(calls).toBe(1);
  });

  it('resolveVetted returns the first public address', async () => {
    const resolver: Resolver = async () => [{ address: '93.184.216.34', family: 4 }];
    await expect(resolveVetted('example.com', { resolver })).resolves.toEqual({
      address: '93.184.216.34',
      family: 4,
    });
  });
});
