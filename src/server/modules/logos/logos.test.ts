import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { AdminProjectDto } from '../../../shared/types.js';
import { buildApp } from '../../app.js';
import { files, projects } from '../../db/schema.js';
import { adminHarness, ORIGIN } from '../../test/harness.js';
import { runRetention } from '../system/retention.js';
import { faviconCandidates } from './favicon.js';
import { detectImageType, largestIcoPng, parseIco } from './image.js';

// ─── Fixtures ────────────────────────────────────────────────────────────────

const solid = (w: number, h = w) =>
  sharp({ create: { width: w, height: h, channels: 4, background: { r: 80, g: 70, b: 220, alpha: 1 } } });

let PNG: Buffer;
let TINY_PNG: Buffer;
let JPEG: Buffer;
let WEBP: Buffer;
let GIF: Buffer;
let BIG_PNG: Buffer;
const SVG_WITH_SCRIPT = Buffer.from(
  `<?xml version="1.0" encoding="UTF-8"?>
<!-- a comment -->
<!DOCTYPE svg>
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
  <script>alert(document.cookie)</script>
  <image href="http://169.254.169.254/latest/meta-data" width="24" height="24"/>
  <rect width="24" height="24" fill="#6366f1"/>
</svg>`,
);

/** An ICO whose entries are the given images (PNG entries, or arbitrary bytes for BMP-like entries). */
function makeIco(entries: { data: Buffer; size: number }[]): Buffer {
  const header = Buffer.alloc(6 + entries.length * 16);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(entries.length, 4);
  let offset = header.length;
  entries.forEach((e, i) => {
    const at = 6 + i * 16;
    header[at] = e.size >= 256 ? 0 : e.size;
    header[at + 1] = e.size >= 256 ? 0 : e.size;
    header.writeUInt16LE(1, at + 4);
    header.writeUInt16LE(32, at + 6);
    header.writeUInt32LE(e.data.length, at + 8);
    header.writeUInt32LE(offset, at + 12);
    offset += e.data.length;
  });
  return Buffer.concat([header, ...entries.map((e) => e.data)]);
}

beforeAll(async () => {
  PNG = await solid(64).png().toBuffer();
  TINY_PNG = await solid(16).png().toBuffer();
  JPEG = await solid(120, 80).jpeg().toBuffer();
  WEBP = await solid(100).webp().toBuffer();
  GIF = await solid(40).gif().toBuffer();
  // Random noise compresses badly: a valid PNG just under 1 MiB.
  const side = 500;
  const noise = Buffer.alloc(side * side * 3);
  for (let i = 0; i < noise.length; i++) noise[i] = (i * 2654435761) >>> 24;
  BIG_PNG = await sharp(noise, { raw: { width: side, height: side, channels: 3 } })
    .png({ compressionLevel: 0 })
    .toBuffer();
});

function multipart(buf: Buffer, opts: { field?: string; filename?: string; type?: string } = {}) {
  const boundary = `----pm-test-${Math.random().toString(16).slice(2)}`;
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="${opts.field ?? 'file'}"; filename="${opts.filename ?? 'logo.png'}"\r\nContent-Type: ${opts.type ?? 'image/png'}\r\n\r\n`,
  );
  return {
    payload: Buffer.concat([head, buf, Buffer.from(`\r\n--${boundary}--\r\n`)]),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

// ─── Pure helpers ────────────────────────────────────────────────────────────

describe('detectImageType', () => {
  it('detects formats from magic bytes only', () => {
    expect(detectImageType(PNG)).toBe('png');
    expect(detectImageType(JPEG)).toBe('jpeg');
    expect(detectImageType(WEBP)).toBe('webp');
    expect(detectImageType(GIF)).toBe('gif');
    expect(detectImageType(SVG_WITH_SCRIPT)).toBe('svg');
    expect(detectImageType(Buffer.from('\uFEFF  <svg viewBox="0 0 1 1"></svg>'))).toBe('svg');
    expect(detectImageType(makeIco([{ data: PNG, size: 64 }]))).toBe('ico');
    expect(detectImageType(Buffer.from('<html><svg></svg></html>'))).toBeNull();
    expect(detectImageType(Buffer.from('%PDF-1.7'))).toBeNull();
    expect(detectImageType(Buffer.from('<?xml version="1.0"?><svgfoo/>'))).toBeNull();
  });
});

describe('ICO parsing', () => {
  it('extracts the largest embedded PNG', async () => {
    const big = await solid(48).png().toBuffer();
    const ico = makeIco([
      { data: TINY_PNG, size: 16 },
      { data: big, size: 48 },
      { data: Buffer.alloc(100, 1), size: 32 },
    ]);
    const entries = parseIco(ico)!;
    expect(entries.map((e) => [e.width, e.isPng])).toEqual([
      [16, true],
      [48, true],
      [32, false],
    ]);
    expect(largestIcoPng(ico)?.equals(big)).toBe(true);
  });

  it('rejects truncated directories', () => {
    const ico = makeIco([{ data: PNG, size: 64 }]);
    expect(parseIco(ico.subarray(0, ico.length - 10))).toBeNull();
    expect(largestIcoPng(makeIco([{ data: Buffer.alloc(40, 1), size: 16 }]))).toBeNull();
  });
});

describe('faviconCandidates', () => {
  it('orders apple-touch-icon, SVG icon, largest sizes, any icon, then /favicon.ico', () => {
    const html = `<!doctype html><html><head>
      <link rel="icon" href="/small.png" sizes="16x16">
      <link rel="stylesheet" href="/x.css">
      <link href='/plain.png' rel='shortcut icon'>
      <LINK REL="icon" type="image/svg+xml" HREF="icons/logo.svg">
      <link rel=icon href=/large.png sizes="32x32 192x192">
      <link rel="apple-touch-icon" href="https://cdn.example.com/apple.png?a=1&amp;b=2">
      <link rel="icon" href="javascript:alert(1)">
      </head><body><link rel="icon" href="/in-body.png"></body></html>`;
    expect(faviconCandidates(html, 'https://app.example.com/sub/page')).toEqual([
      'https://cdn.example.com/apple.png?a=1&b=2',
      'https://app.example.com/sub/icons/logo.svg',
      'https://app.example.com/large.png',
      'https://app.example.com/small.png',
      'https://app.example.com/plain.png',
      'https://app.example.com/favicon.ico',
    ]);
  });

  it('falls back to /favicon.ico without any link tags', () => {
    expect(faviconCandidates('', 'http://a.example:8080/x/')).toEqual(['http://a.example:8080/favicon.ico']);
  });
});

// ─── Upload ──────────────────────────────────────────────────────────────────

const dirs: string[] = [];
function tmpDataDir() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-logos-'));
  dirs.push(d);
  return d;
}
afterAll(() => {
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});

async function logoHarness(env: Record<string, string> = {}, opts: { faviconAutoFetch?: boolean } = {}) {
  const dataDir = tmpDataDir();
  const h = await adminHarness({ env: { DATA_DIR: dataDir, ...env }, ...opts });
  const api = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: unknown) =>
    h.app.inject({
      method,
      url,
      headers: h.auth.headers,
      ...(payload !== undefined ? { payload } : {}),
    } as never);
  const upload = (id: number, buf: Buffer, o?: Parameters<typeof multipart>[1]) => {
    const m = multipart(buf, o);
    return h.app.inject({
      method: 'POST',
      url: `/api/admin/projects/${id}/logo`,
      headers: { ...h.auth.headers, 'content-type': m.contentType },
      payload: m.payload,
    });
  };
  const create = async (body: Record<string, unknown> = { nameOverride: 'Globemory' }) => {
    const res = await api('POST', '/api/admin/projects', body);
    expect(res.statusCode).toBe(201);
    return res.json() as AdminProjectDto;
  };
  const logosDir = path.join(dataDir, 'uploads', 'logos');
  return { ...h, api, upload, create, dataDir, logosDir };
}

type LogoHarness = Awaited<ReturnType<typeof logoHarness>>;
let h: LogoHarness | null = null;
afterEach(async () => {
  await h?.close();
  h = null;
});

describe('logo upload', () => {
  it.each([
    ['PNG', () => PNG],
    ['JPEG', () => JPEG],
    ['WebP', () => WEBP],
    ['GIF', () => GIF],
    ['SVG', () => SVG_WITH_SCRIPT],
    ['a PNG just under 1 MiB', () => BIG_PNG],
  ])('stores %s as a 256 px WebP', async (_name, buf) => {
    h = await logoHarness();
    const p = await h.create();
    // The client file name and MIME type are ignored.
    const res = await h.upload(p.id, buf(), { filename: 'logo.txt', type: 'text/plain' });
    expect(res.statusCode, res.body).toBe(200);
    const dto = res.json() as AdminProjectDto;
    expect(dto.logo.upload).toMatchObject({ mime: 'image/webp', width: 256, height: 256 });
    expect(dto.logo.url).toBe(dto.logo.upload!.url);

    const served = await h.api('GET', dto.logo.url!);
    expect(served.statusCode).toBe(200);
    expect(served.headers['content-type']).toBe('image/webp');
    const meta = await sharp(served.rawPayload).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(['webp', 256, 256]);
    expect(meta.exif).toBeUndefined();
    expect(fs.readdirSync(h.logosDir)).toEqual([
      `${dto.logo.upload!.url.split('/').pop()!.split('?')[0]}.webp`,
    ]);
  });

  it('rasterises an SVG with a script: the served bytes are WebP, with no script', async () => {
    h = await logoHarness();
    const p = await h.create();
    const dto = (await h.upload(p.id, SVG_WITH_SCRIPT, { type: 'image/svg+xml' })).json() as AdminProjectDto;
    const served = await h.api('GET', dto.logo.url!);
    expect(served.rawPayload.subarray(8, 12).toString()).toBe('WEBP');
    expect(served.body).not.toContain('script');
    expect(served.headers['content-security-policy']).toBe("default-src 'none'; sandbox");
    expect(served.headers['x-content-type-options']).toBe('nosniff');
    expect(served.headers['content-disposition']).toBe('inline');
  });

  it('rejects other types, oversized files and malformed requests with clear errors', async () => {
    h = await logoHarness();
    const p = await h.create();
    const text = await h.upload(p.id, Buffer.from('just some text'), {
      type: 'image/png',
      filename: 'a.png',
    });
    expect(text.statusCode).toBe(415);
    expect(text.json().error).toEqual({
      code: 'unsupported_image',
      message: 'Use a PNG, JPEG, WebP, GIF or SVG image.',
    });
    const ico = await h.upload(p.id, makeIco([{ data: PNG, size: 64 }]));
    expect(ico.json().error.code).toBe('unsupported_image');

    const tooBig = await h.upload(p.id, Buffer.concat([PNG, Buffer.alloc(1024 * 1024)]));
    expect(tooBig.statusCode).toBe(413);
    expect(tooBig.json().error).toEqual({ code: 'file_too_large', message: 'The file is larger than 1 MB.' });

    const broken = await h.upload(p.id, PNG.subarray(0, 60));
    expect(broken.statusCode).toBe(400);
    expect(broken.json().error.code).toBe('invalid_image');

    const wrongField = await h.upload(p.id, PNG, { field: 'logo' });
    expect(wrongField.statusCode).toBe(400);

    const json = await h.api('POST', `/api/admin/projects/${p.id}/logo`, { file: 'x' });
    expect(json.statusCode).toBe(415);

    expect(fs.existsSync(h.logosDir) ? fs.readdirSync(h.logosDir) : []).toEqual([]);
    expect(h.ctx.db.select().from(files).all()).toEqual([]);
  });

  it('requires a session and CSRF', async () => {
    h = await logoHarness();
    const p = await h.create();
    const m = multipart(PNG);
    const anon = await h.app.inject({
      method: 'POST',
      url: `/api/admin/projects/${p.id}/logo`,
      headers: { origin: ORIGIN, 'content-type': m.contentType },
      payload: m.payload,
    });
    expect(anon.statusCode).toBe(401);
    const noCsrf = await h.app.inject({
      method: 'POST',
      url: `/api/admin/projects/${p.id}/logo`,
      headers: { cookie: h.auth.cookie, origin: ORIGIN, 'content-type': m.contentType },
      payload: m.payload,
    });
    expect(noCsrf.statusCode).toBe(403);
  });

  it('replaces the previous upload, deletes its file, and removes it on DELETE', async () => {
    h = await logoHarness();
    const p = await h.create();
    const first = (await h.upload(p.id, PNG)).json() as AdminProjectDto;
    const second = (await h.upload(p.id, JPEG)).json() as AdminProjectDto;
    expect(second.logo.url).not.toBe(first.logo.url);
    expect(fs.readdirSync(h.logosDir)).toHaveLength(1);
    expect((await h.api('GET', first.logo.url!)).statusCode).toBe(404);

    await h.api('PATCH', `/api/admin/projects/${p.id}/logo`, { logoMode: 'upload' });
    const removed = (await h.api('DELETE', `/api/admin/projects/${p.id}/logo`)).json() as AdminProjectDto;
    expect(removed.logo).toEqual({ mode: 'auto', url: null, upload: null, favicon: null });
    expect(fs.readdirSync(h.logosDir)).toEqual([]);
  });

  it('logo modes: initials hides the image; upload/favicon need a file', async () => {
    h = await logoHarness();
    const p = await h.create();
    const bad = await h.api('PATCH', `/api/admin/projects/${p.id}/logo`, { logoMode: 'favicon' });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error.message).toBe('No favicon has been fetched yet.');
    const invalid = await h.api('PATCH', `/api/admin/projects/${p.id}/logo`, { logoMode: 'emoji' });
    expect(invalid.statusCode).toBe(400);

    await h.upload(p.id, PNG);
    const initials = (
      await h.api('PATCH', `/api/admin/projects/${p.id}/logo`, { logoMode: 'initials' })
    ).json() as AdminProjectDto;
    expect(initials.logo.mode).toBe('initials');
    expect(initials.logo.url).toBeNull();
    expect(initials.logo.upload).not.toBeNull();
    // Uploading while in "initials" switches to "upload", so the new image is visible.
    const again = (await h.upload(p.id, GIF)).json() as AdminProjectDto;
    expect(again.logo.mode).toBe('upload');
    expect(again.logo.url).toBe(again.logo.upload!.url);
  });

  it('deleting a project removes its files from disk', async () => {
    h = await logoHarness();
    const p = await h.create();
    await h.upload(p.id, PNG);
    expect(fs.readdirSync(h.logosDir)).toHaveLength(1);
    expect((await h.api('DELETE', `/api/admin/projects/${p.id}`)).statusCode).toBe(204);
    expect(fs.readdirSync(h.logosDir)).toEqual([]);
  });

  it('the retention sweep removes orphan and temp files but keeps live ones', async () => {
    h = await logoHarness();
    const p = await h.create();
    await h.upload(p.id, PNG);
    fs.writeFileSync(path.join(h.logosDir, '00000000-0000-4000-8000-000000000000.webp'), 'x');
    fs.writeFileSync(path.join(h.logosDir, 'abc.tmp'), 'x');
    const res = await runRetention(
      h.ctx.db,
      h.ctx.sqlite,
      h.ctx.sessions,
      h.clock.now(),
      h.ctx.config.uploadsDir,
    );
    expect(res.orphanFiles).toBe(2);
    expect(fs.readdirSync(h.logosDir)).toHaveLength(1);
  });
});

// ─── Serving & access control ────────────────────────────────────────────────

describe('GET /api/logos/:fileId', () => {
  it('a private project logo is 404 without a session and 200 with one', async () => {
    h = await logoHarness();
    const p = await h.create();
    const dto = (await h.upload(p.id, PNG)).json() as AdminProjectDto;
    const url = dto.logo.url!;

    const anon = await h.app.inject({ method: 'GET', url });
    expect(anon.statusCode).toBe(404);
    expect(anon.json()).toEqual({ error: { code: 'not_found', message: 'Not found.' } });

    const admin = await h.app.inject({ method: 'GET', url, headers: { cookie: h.auth.cookie } });
    expect(admin.statusCode).toBe(200);
    expect(admin.headers['cache-control']).toBe('private, no-store');
  });

  it('a public project serves its active logo to visitors, cached by version', async () => {
    h = await logoHarness();
    const p = await h.create();
    const dto = (await h.upload(p.id, PNG)).json() as AdminProjectDto;
    h.ctx.db.update(projects).set({ isPublic: true }).where(eq(projects.id, p.id)).run();
    const url = dto.logo.url!;

    const ok = await h.app.inject({ method: 'GET', url });
    expect(ok.statusCode).toBe(200);
    expect(ok.headers['cache-control']).toBe('public, max-age=86400, immutable');
    const noVersion = await h.app.inject({ method: 'GET', url: url.split('?')[0]! });
    expect(noVersion.headers['cache-control']).toBe('public, max-age=300');

    // show_logo off → the same 404.
    h.ctx.db.update(projects).set({ showLogo: false }).where(eq(projects.id, p.id)).run();
    expect((await h.app.inject({ method: 'GET', url })).statusCode).toBe(404);
    h.ctx.db
      .update(projects)
      .set({ showLogo: true, logoMode: 'initials' })
      .where(eq(projects.id, p.id))
      .run();
    // Not the currently resolved logo → 404 too.
    expect((await h.app.inject({ method: 'GET', url })).statusCode).toBe(404);
  });

  it('unknown and malformed ids return the same 404', async () => {
    h = await logoHarness();
    for (const url of [
      '/api/logos/00000000-0000-4000-8000-000000000000',
      '/api/logos/not-a-uuid',
      '/api/logos/..%2F..%2Fmonitor.db',
      `/api/logos/${'a'.repeat(90)}`,
    ]) {
      const res = await h.app.inject({ method: 'GET', url });
      expect(res.statusCode, url).toBe(404);
      expect(res.json()).toEqual({ error: { code: 'not_found', message: 'Not found.' } });
    }
  });

  it('no uploads directory is reachable statically', async () => {
    h = await logoHarness();
    const p = await h.create();
    const dto = (await h.upload(p.id, PNG)).json() as AdminProjectDto;
    h.ctx.db.update(projects).set({ isPublic: true }).where(eq(projects.id, p.id)).run();
    const id = dto.logo.url!.split('/').pop()!.split('?')[0]!;
    const webRoot = tmpDataDir();
    fs.writeFileSync(path.join(webRoot, 'index.html'), '<!doctype html><title>spa</title>');
    const app = await buildApp(h.ctx, { logRequests: false, webRoot });
    try {
      for (const url of [
        `/uploads/logos/${id}.webp`,
        `/data/uploads/logos/${id}.webp`,
        `/logos/${id}.webp`,
        `/api/uploads/logos/${id}.webp`,
        `/${path.relative(webRoot, path.join(h.logosDir, `${id}.webp`))}`,
      ]) {
        const res = await app.inject({ method: 'GET', url });
        expect(res.headers['content-type'], url).not.toBe('image/webp');
        expect(res.rawPayload.subarray(8, 12).toString(), url).not.toBe('WEBP');
      }
    } finally {
      await app.close();
    }
  });
});

// ─── Favicon discovery ───────────────────────────────────────────────────────

type Route = { status?: number; type?: string; body: Buffer | string };
const servers: http.Server[] = [];
async function site(routes: Record<string, Route>) {
  const hits: string[] = [];
  const server = http.createServer((req, res) => {
    const p = (req.url ?? '/').split('?')[0]!;
    hits.push(p);
    const r = routes[p];
    if (!r) {
      res.writeHead(404).end('not found');
      return;
    }
    res.writeHead(r.status ?? 200, { 'content-type': r.type ?? 'application/octet-stream' }).end(r.body);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  servers.push(server);
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, hits };
}
afterAll(async () => {
  await Promise.all(servers.map((s) => new Promise((r) => s.close(r))));
});

const html = (headTags: string) => ({
  type: 'text/html',
  body: `<!doctype html><html><head><title>App</title>${headTags}</head><body>hi</body></html>`,
});

describe('favicon discovery', () => {
  it('uses the apple-touch-icon when present', async () => {
    const apple = await solid(180).png().toBuffer();
    const s = await site({
      '/': html(
        '<link rel="icon" href="/fav.png" sizes="32x32"><link rel="apple-touch-icon" href="/apple.png">',
      ),
      '/apple.png': { type: 'image/png', body: apple },
      '/fav.png': { type: 'image/png', body: TINY_PNG },
    });
    h = await logoHarness({ ALLOW_PRIVATE_TARGETS: 'true' }, { faviconAutoFetch: true });
    const p = await h.create({ appUrl: `${s.url}/`, nameOverride: 'Apple' });
    await h.ctx.logos.idle();
    const dto = (await h.api('GET', `/api/admin/projects/${p.id}`)).json() as AdminProjectDto;
    expect(dto.logo.favicon).toMatchObject({ mime: 'image/webp', width: 256 });
    expect(dto.logo.url).toBe(dto.logo.favicon!.url);
    expect(s.hits).toEqual(['/', '/apple.png']);
  });

  it('falls back to /favicon.ico and extracts its largest PNG', async () => {
    const ico = makeIco([
      { data: TINY_PNG, size: 16 },
      { data: await solid(32).png().toBuffer(), size: 32 },
    ]);
    const s = await site({ '/': html(''), '/favicon.ico': { type: 'image/x-icon', body: ico } });
    h = await logoHarness({ ALLOW_PRIVATE_TARGETS: 'true' });
    const p = await h.create({ appUrl: `${s.url}/`, nameOverride: 'Ico' });
    const res = await h.api('POST', `/api/admin/projects/${p.id}/logo/favicon`);
    expect(res.statusCode, res.body).toBe(200);
    const dto = res.json() as AdminProjectDto;
    expect(dto.logo.favicon).toMatchObject({ mime: 'image/webp', width: 256 });
    expect(s.hits).toEqual(['/', '/favicon.ico']);
  });

  it('keeps a raw ICO without PNG entries as image/x-icon', async () => {
    const ico = makeIco([{ data: Buffer.alloc(1128, 7), size: 16 }]);
    const s = await site({ '/': { status: 500, body: 'boom' }, '/favicon.ico': { body: ico } });
    h = await logoHarness({ ALLOW_PRIVATE_TARGETS: 'true' });
    const p = await h.create({ appUrl: `${s.url}/`, nameOverride: 'Raw' });
    const dto = (await h.api('POST', `/api/admin/projects/${p.id}/logo/favicon`)).json() as AdminProjectDto;
    expect(dto.logo.favicon).toMatchObject({ mime: 'image/x-icon', width: 16, height: 16 });
    const served = await h.api('GET', dto.logo.url!);
    expect(served.headers['content-type']).toBe('image/x-icon');
    expect(served.rawPayload.equals(ico)).toBe(true);
  });

  it('rasterises an SVG icon, skipping broken candidates', async () => {
    const s = await site({
      '/app/': html(
        '<link rel="icon" type="image/svg+xml" href="icon.svg"><link rel="icon" href="/missing.png">',
      ),
      '/app/icon.svg': { type: 'image/svg+xml', body: SVG_WITH_SCRIPT },
    });
    h = await logoHarness({ ALLOW_PRIVATE_TARGETS: 'true' });
    const p = await h.create({ appUrl: `${s.url}/app/`, nameOverride: 'Svg' });
    const dto = (await h.api('POST', `/api/admin/projects/${p.id}/logo/favicon`)).json() as AdminProjectDto;
    expect(dto.logo.favicon).toMatchObject({ mime: 'image/webp' });
    expect(s.hits).toEqual(['/app/', '/app/icon.svg']);
  });

  it('upscales tiny icons with nearest-neighbour (no blur)', async () => {
    const checker = await sharp(
      Buffer.from(Array.from({ length: 16 * 16 }, (_, i) => (((i % 16) + Math.floor(i / 16)) % 2 ? 255 : 0))),
      { raw: { width: 16, height: 16, channels: 1 } },
    )
      .png()
      .toBuffer();
    const s = await site({ '/': html('<link rel="icon" href="/f.png">'), '/f.png': { body: checker } });
    h = await logoHarness({ ALLOW_PRIVATE_TARGETS: 'true' });
    const p = await h.create({ appUrl: `${s.url}/`, nameOverride: 'Tiny' });
    const dto = (await h.api('POST', `/api/admin/projects/${p.id}/logo/favicon`)).json() as AdminProjectDto;
    const served = await h.api('GET', dto.logo.url!);
    const { data } = await sharp(served.rawPayload).greyscale().raw().toBuffer({ resolveWithObject: true });
    // With nearest-neighbour every pixel stays (almost) pure black or white.
    const mid = [...data].filter((v) => v > 40 && v < 215).length;
    expect(mid / data.length).toBeLessThan(0.02);
  });

  it('keeps the previous favicon when a re-fetch finds nothing, and auto falls back to initials', async () => {
    const routes: Record<string, Route> = { '/': html(''), '/favicon.ico': { type: 'image/png', body: PNG } };
    const s = await site(routes);
    h = await logoHarness({ ALLOW_PRIVATE_TARGETS: 'true' });
    const p = await h.create({ appUrl: `${s.url}/`, nameOverride: 'Keep' });
    const first = (await h.api('POST', `/api/admin/projects/${p.id}/logo/favicon`)).json() as AdminProjectDto;
    expect(first.logo.favicon).not.toBeNull();

    delete routes['/favicon.ico'];
    h.clock.advance(11_000);
    const res = await h.api('POST', `/api/admin/projects/${p.id}/logo/favicon`);
    expect(res.statusCode).toBe(422);
    expect(res.json().error.message).toBe('No usable favicon was found. The previous one is kept.');
    const after = (await h.api('GET', `/api/admin/projects/${p.id}`)).json() as AdminProjectDto;
    expect(after.logo.favicon).toEqual(first.logo.favicon);
  });

  it('manual re-fetch is throttled and needs an app URL', async () => {
    const s = await site({ '/': html(''), '/favicon.ico': { body: PNG } });
    h = await logoHarness({ ALLOW_PRIVATE_TARGETS: 'true' });
    const noUrl = await h.create({ nameOverride: 'No URL' });
    expect((await h.api('POST', `/api/admin/projects/${noUrl.id}/logo/favicon`)).statusCode).toBe(409);
    const p = await h.create({ appUrl: `${s.url}/`, nameOverride: 'Throttle' });
    expect((await h.api('POST', `/api/admin/projects/${p.id}/logo/favicon`)).statusCode).toBe(200);
    expect((await h.api('POST', `/api/admin/projects/${p.id}/logo/favicon`)).statusCode).toBe(429);
  });

  it('goes through safeFetch: private targets are blocked and never contacted', async () => {
    const s = await site({ '/': html(''), '/favicon.ico': { body: PNG } });
    h = await logoHarness({ ALLOW_PRIVATE_TARGETS: 'false' }, { faviconAutoFetch: true });
    const p = await h.create({ appUrl: `${s.url}/`, nameOverride: 'Blocked' });
    await h.ctx.logos.idle();
    const res = await h.api('POST', `/api/admin/projects/${p.id}/logo/favicon`);
    expect(res.statusCode).toBe(422);
    expect(s.hits).toEqual([]);
    expect(h.ctx.db.select().from(files).all()).toEqual([]);
  });

  it('a URL change triggers discovery for the new site', async () => {
    const a = await site({ '/': html(''), '/favicon.ico': { body: PNG } });
    const b = await site({ '/': html(''), '/favicon.ico': { body: JPEG } });
    h = await logoHarness({ ALLOW_PRIVATE_TARGETS: 'true' }, { faviconAutoFetch: true });
    const p = await h.create({ appUrl: `${a.url}/`, nameOverride: 'Moves' });
    await h.ctx.logos.idle();
    const before = (await h.api('GET', `/api/admin/projects/${p.id}`)).json() as AdminProjectDto;
    await h.api('PATCH', `/api/admin/projects/${p.id}`, { nameOverride: 'Moves again' });
    await h.ctx.logos.idle();
    expect(b.hits).toEqual([]);
    await h.api('PATCH', `/api/admin/projects/${p.id}`, { appUrl: `${b.url}/` });
    await h.ctx.logos.idle();
    const after = (await h.api('GET', `/api/admin/projects/${p.id}`)).json() as AdminProjectDto;
    expect(b.hits).toEqual(['/', '/favicon.ico']);
    expect(after.logo.favicon!.url).not.toBe(before.logo.favicon!.url);
    expect(fs.readdirSync(h.logosDir)).toHaveLength(1);
  });
});
