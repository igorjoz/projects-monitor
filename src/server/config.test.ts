import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from './config.js';

describe('loadConfig', () => {
  it('requires APP_ORIGIN and never prints values', () => {
    expect(() => loadConfig({ SMTP_PASS: 'super-secret' })).toThrow(ConfigError);
    try {
      loadConfig({ SMTP_PASS: 'super-secret', APP_ORIGIN: 'not a url' });
    } catch (e) {
      expect((e as Error).message).toContain('APP_ORIGIN');
      expect((e as Error).message).not.toContain('super-secret');
      expect((e as Error).message).not.toContain('not a url');
    }
  });

  it('refuses ALLOW_PRIVATE_TARGETS in production', () => {
    expect(() =>
      loadConfig({ APP_ORIGIN: 'https://m.example', NODE_ENV: 'production', ALLOW_PRIVATE_TARGETS: 'true' }),
    ).toThrow(/ALLOW_PRIVATE_TARGETS/);
  });

  it('uses the __Host- cookie over HTTPS only', () => {
    expect(loadConfig({ APP_ORIGIN: 'https://m.example' }).session.cookieName).toBe('__Host-pm_session');
    const dev = loadConfig({ APP_ORIGIN: 'http://localhost:5173', NODE_ENV: 'development' });
    expect(dev.session.cookieName).toBe('pm_session');
    expect(dev.session.secureCookie).toBe(false);
  });

  it('requires MAIL_FROM and ALERT_TO with SMTP', () => {
    expect(() => loadConfig({ APP_ORIGIN: 'https://m.example', SMTP_HOST: 'smtp.example' })).toThrow(
      /MAIL_FROM/,
    );
    const c = loadConfig({
      APP_ORIGIN: 'https://m.example/some/path',
      SMTP_HOST: 'smtp.example',
      MAIL_FROM: 'a@b.c',
      ALERT_TO: 'x@y.z, q@w.e',
    });
    expect(c.smtp?.to).toEqual(['x@y.z', 'q@w.e']);
    expect(c.appOrigin).toBe('https://m.example');
  });

  it('treats empty strings as unset', () => {
    const c = loadConfig({ APP_ORIGIN: 'https://m.example', GITHUB_TOKEN: '', HEARTBEAT_URL: '' });
    expect(c.github.token).toBeUndefined();
    expect(c.heartbeatUrl).toBeUndefined();
  });
});
