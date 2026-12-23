import { Writable } from 'node:stream';
import { pino } from 'pino';
import { describe, expect, it } from 'vitest';
import { loggerOptions } from './logger.js';

describe('logger redaction', () => {
  it('redacts cookies, authorization, passwords and tokens', () => {
    const lines: string[] = [];
    const sink = new Writable({
      write(chunk, _e, cb) {
        lines.push(chunk.toString());
        cb();
      },
    });
    const log = pino(loggerOptions('info'), sink);
    log.info(
      {
        req: { headers: { cookie: 'pm_session=abc', authorization: 'Bearer ghp_secret' } },
        body: { password: 'hunter2hunter2', token: 'tok' },
        token: 'top-level',
      },
      'test',
    );
    const out = lines.join('');
    expect(out).not.toContain('abc');
    expect(out).not.toContain('ghp_secret');
    expect(out).not.toContain('hunter2');
    expect(out).not.toContain('top-level');
    expect(out).toContain('[redacted]');
  });
});
