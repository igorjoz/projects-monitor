import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { registeredRoutes } from '../app.js';
import { sessions } from '../db/schema.js';
import { DAY, MINUTE } from '../lib/time.js';
import { adminHarness, createAdmin, createHarness, type Harness, login, ORIGIN } from '../test/harness.js';
import { sha256 } from './sessions.js';

let h: Harness | undefined;
afterEach(async () => {
  await h?.close();
  h = undefined;
});

describe('login', () => {
  it('sets an HttpOnly SameSite=Strict cookie and stores only the token hash', async () => {
    h = await createHarness();
    await createAdmin(h);
    const res = await h.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { origin: ORIGIN },
      payload: { username: 'IGOR', password: 'correct horse battery' },
    });
    expect(res.statusCode).toBe(200);
    const cookie = String(res.headers['set-cookie']);
    expect(cookie).toMatch(/^__Host-pm_session=/);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('Secure');
    expect(cookie).toContain('SameSite=Strict');
    expect(cookie).toContain('Path=/');
    const token = cookie.split(';')[0]!.split('=')[1]!;
    const rows = h.ctx.db.select().from(sessions).all();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.idHash).toBe(sha256(token));
    expect(JSON.stringify(rows)).not.toContain(token);
    expect(res.json()).toEqual({ user: { username: 'igor' }, csrfToken: expect.any(String) });
  });

  it('returns a generic 401 for a wrong password or an unknown user', async () => {
    h = await createHarness();
    await createAdmin(h);
    for (const payload of [
      { username: 'igor', password: 'wrong password!!' },
      { username: 'nobody', password: 'whatever whatever' },
    ]) {
      const res = await h.app.inject({
        method: 'POST',
        url: '/api/auth/login',
        headers: { origin: ORIGIN },
        payload,
      });
      expect(res.statusCode).toBe(401);
      expect(res.json()).toEqual({
        error: { code: 'invalid_credentials', message: 'Incorrect username or password.' },
      });
    }
  });

  it('rejects login from a foreign origin (login CSRF)', async () => {
    h = await createHarness();
    await createAdmin(h);
    const res = await h.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { origin: 'https://evil.example' },
      payload: { username: 'igor', password: 'correct horse battery' },
    });
    expect(res.statusCode).toBe(403);
  });

  it('rate limits after 5 failures per IP within 15 minutes', async () => {
    h = await createHarness();
    await createAdmin(h);
    const attempt = () =>
      h!.app.inject({
        method: 'POST',
        url: '/api/auth/login',
        headers: { origin: ORIGIN },
        payload: { username: 'igor', password: 'nope nope nope' },
      });
    for (let i = 0; i < 5; i++) expect((await attempt()).statusCode).toBe(401);
    const blocked = await attempt();
    expect(blocked.statusCode).toBe(429);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    h.clock.advance(15 * MINUTE + 1);
    expect((await attempt()).statusCode).toBe(401);
  });
});

describe('sessions', () => {
  it('reports the session and its CSRF token', async () => {
    h = await adminHarness();
    const { auth } = h as Awaited<ReturnType<typeof adminHarness>>;
    const res = await h.app.inject({
      method: 'GET',
      url: '/api/auth/session',
      headers: { cookie: auth.cookie },
    });
    expect(res.json()).toEqual({ authenticated: true, user: { username: 'igor' }, csrfToken: auth.csrf });
    const anon = await h.app.inject({ method: 'GET', url: '/api/auth/session' });
    expect(anon.json()).toEqual({ authenticated: false });
  });

  it('expires after the idle timeout and after the absolute lifetime', async () => {
    h = await adminHarness();
    const { auth } = h as Awaited<ReturnType<typeof adminHarness>>;
    const get = () =>
      h!.app.inject({ method: 'GET', url: '/api/admin/overview', headers: { cookie: auth.cookie } });
    expect((await get()).statusCode).toBe(200);
    h.clock.advance(7 * DAY + 1);
    expect((await get()).statusCode).toBe(401);
    expect(h.ctx.db.select().from(sessions).all()).toHaveLength(0);
  });

  it('touching extends the idle window but never past the absolute lifetime', async () => {
    h = await adminHarness();
    const { auth } = h as Awaited<ReturnType<typeof adminHarness>>;
    const get = () =>
      h!.app.inject({ method: 'GET', url: '/api/admin/overview', headers: { cookie: auth.cookie } });
    for (let d = 0; d < 29; d++) {
      h.clock.advance(DAY);
      expect((await get()).statusCode).toBe(200);
    }
    h.clock.advance(DAY);
    expect((await get()).statusCode).toBe(401);
  });

  it('logout revokes the session', async () => {
    h = await adminHarness();
    const { auth } = h as Awaited<ReturnType<typeof adminHarness>>;
    const out = await h.app.inject({ method: 'POST', url: '/api/auth/logout', headers: auth.headers });
    expect(out.statusCode).toBe(204);
    const res = await h.app.inject({
      method: 'GET',
      url: '/api/admin/overview',
      headers: { cookie: auth.cookie },
    });
    expect(res.statusCode).toBe(401);
  });

  it('a new login rotates the session (fixation)', async () => {
    h = await adminHarness();
    const { auth } = h as Awaited<ReturnType<typeof adminHarness>>;
    const res = await h.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { origin: ORIGIN, cookie: auth.cookie },
      payload: { username: 'igor', password: 'correct horse battery' },
    });
    expect(res.statusCode).toBe(200);
    const rows = h.ctx.db.select().from(sessions).all();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.idHash).not.toBe(sha256(auth.cookie.split('=')[1]!));
  });

  it('password change revokes other sessions and keeps the current one', async () => {
    h = await adminHarness();
    const { auth } = h as Awaited<ReturnType<typeof adminHarness>>;
    const other = await login(h);
    const res = await h.app.inject({
      method: 'POST',
      url: '/api/auth/password',
      headers: auth.headers,
      payload: { currentPassword: 'correct horse battery', newPassword: 'an even better passphrase' },
    });
    expect(res.statusCode).toBe(204);
    const rows = h.ctx.db.select().from(sessions).all();
    expect(rows.map((r) => r.idHash)).toEqual([sha256(auth.cookie.split('=')[1]!)]);
    expect(rows.some((r) => r.idHash === sha256(other.cookie.split('=')[1]!))).toBe(false);
    await expect(login(h, 'igor', 'an even better passphrase')).resolves.toBeTruthy();
    expect(h.ctx.db.select().from(sessions).where(eq(sessions.userId, rows[0]!.userId)).all().length).toBe(2);
  });
});

describe('route protection and CSRF', () => {
  it('every /api/admin route returns 401 without a session', async () => {
    h = await createHarness();
    const routes = registeredRoutes(h.app)
      .filter((r) => r.url.startsWith('/api/admin'))
      .map((r) => ({ method: r.method, url: r.url.replace(/:id/g, '1') }));
    expect(routes.length).toBeGreaterThan(20);
    for (const r of routes) {
      const res = await h.app.inject({ method: r.method as 'GET', url: r.url, headers: { origin: ORIGIN } });
      expect(res.statusCode, `${r.method} ${r.url}`).toBe(401);
      expect(res.json().error.code).toBe('unauthenticated');
    }
  });

  it('mutations need a matching CSRF token and origin', async () => {
    h = await adminHarness();
    const { auth } = h as Awaited<ReturnType<typeof adminHarness>>;
    const payload = { nameOverride: 'X' };
    const post = (headers: Record<string, string>) =>
      h!.app.inject({ method: 'POST', url: '/api/admin/projects', headers, payload });
    expect((await post({ cookie: auth.cookie, origin: ORIGIN })).statusCode).toBe(403);
    expect((await post({ cookie: auth.cookie, origin: ORIGIN, 'x-csrf-token': 'nope' })).statusCode).toBe(
      403,
    );
    expect(
      (await post({ cookie: auth.cookie, origin: 'https://evil.example', 'x-csrf-token': auth.csrf }))
        .statusCode,
    ).toBe(403);
    expect((await post({ cookie: auth.cookie, 'x-csrf-token': auth.csrf })).statusCode).toBe(403);
    expect((await post(auth.headers)).statusCode).toBe(201);
  });
});

describe('headers and errors', () => {
  it('sets security headers and no-store on API responses', async () => {
    h = await createHarness();
    const res = await h.app.inject({ method: 'GET', url: '/api/auth/session' });
    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
    expect(res.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(res.headers['content-security-policy']).toMatch(/script-src 'self' 'sha256-/);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('unknown API routes return the JSON 404 envelope', async () => {
    h = await createHarness();
    const res = await h.app.inject({ method: 'GET', url: '/api/nope' });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: { code: 'not_found', message: 'Not found.' } });
  });

  it('/healthz reports db and tick status', async () => {
    h = await createHarness();
    const res = await h.app.inject({ method: 'GET', url: '/healthz' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok', db: true, lastTickAgeS: 0 });
  });
});
