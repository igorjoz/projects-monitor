// Logo storage, resolution and access control (ROADMAP §4.13, §11).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { eq, inArray } from 'drizzle-orm';
import type { LogoMode } from '../../../shared/constants.js';
import type { LogoFileDto, ProjectLogoDto } from '../../../shared/types.js';
import type { Db } from '../../db/client.js';
import { type FileRow, files, type ProjectRow, projects } from '../../db/schema.js';
import { FetchFailure } from '../../lib/classify.js';
import { AppError, badRequest, conflict, notFound, tooManyRequests } from '../../lib/errors.js';
import type { Resolver } from '../../lib/safe-fetch.js';
import type { Clock } from '../../lib/time.js';
import type { Logger } from '../../logger.js';
import { discoverFavicon } from './favicon.js';
import { detectImageType, ImageError, MAX_UPLOAD_BYTES, type ProcessedImage, toLogoWebp } from './image.js';

export const MANUAL_FAVICON_THROTTLE_MS = 10_000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

type LogoRefs = Pick<ProjectRow, 'logoMode' | 'logoUploadFileId' | 'logoFaviconFileId'>;

/** The file id of the logo a project currently shows, or null for initials (§11.1). */
export function resolvedLogoFileId(p: LogoRefs): string | null {
  switch (p.logoMode) {
    case 'auto':
      return p.logoUploadFileId ?? p.logoFaviconFileId;
    case 'upload':
      return p.logoUploadFileId;
    case 'favicon':
      return p.logoFaviconFileId;
    case 'initials':
      return null;
  }
}

/** `?v=` is a prefix of the content hash, so a new file always gets a new URL. */
export const logoVersion = (f: Pick<FileRow, 'sha256'>) => f.sha256.slice(0, 16);
export const logoUrl = (f: Pick<FileRow, 'id' | 'sha256'>) => `/api/logos/${f.id}?v=${logoVersion(f)}`;

const toFileDto = (f: FileRow): LogoFileDto => ({
  url: logoUrl(f),
  mime: f.mime,
  width: f.width,
  height: f.height,
  createdAt: f.createdAt,
});

/** Loads every logo file referenced by these projects, keyed by id. */
export function loadLogoFiles(db: Db, rows: LogoRefs[]): Map<string, FileRow> {
  const ids = rows.flatMap((p) => [p.logoUploadFileId, p.logoFaviconFileId]).filter((x): x is string => !!x);
  if (ids.length === 0) return new Map();
  return new Map(
    db
      .select()
      .from(files)
      .where(inArray(files.id, [...new Set(ids)]))
      .all()
      .map((f) => [f.id, f]),
  );
}

export function toProjectLogoDto(p: LogoRefs, fileMap: Map<string, FileRow>): ProjectLogoDto {
  const upload = p.logoUploadFileId ? fileMap.get(p.logoUploadFileId) : undefined;
  const favicon = p.logoFaviconFileId ? fileMap.get(p.logoFaviconFileId) : undefined;
  const resolvedId = resolvedLogoFileId(p);
  const resolved = resolvedId ? fileMap.get(resolvedId) : undefined;
  return {
    mode: p.logoMode,
    url: resolved ? logoUrl(resolved) : null,
    upload: upload ? toFileDto(upload) : null,
    favicon: favicon ? toFileDto(favicon) : null,
  };
}

export interface ServedLogo {
  filePath: string;
  mime: string;
  cacheControl: string;
}

export interface LogoServiceDeps {
  db: Db;
  clock: Clock;
  log: Logger;
  uploadsDir: string;
  allowPrivateTargets: boolean;
  resolver?: Resolver;
  /** Fetch the favicon in the background when a URL is set (off in most tests). */
  autoFetch: boolean;
}

export class LogoService {
  private readonly inFlight = new Map<number, Promise<boolean>>();
  private readonly lastManual = new Map<number, number>();

  constructor(private readonly d: LogoServiceDeps) {}

  get dir() {
    return path.join(this.d.uploadsDir, 'logos');
  }

  private filePath(f: Pick<FileRow, 'id' | 'mime'>) {
    return path.join(this.dir, `${f.id}.${f.mime === 'image/x-icon' ? 'ico' : 'webp'}`);
  }

  private project(id: number): ProjectRow {
    const p = this.d.db.select().from(projects).where(eq(projects.id, id)).get();
    if (!p) throw notFound();
    return p;
  }

  /** Writes the file atomically (temp file + rename), then records it and points the project at it. */
  private async store(projectId: number, kind: FileRow['kind'], image: ProcessedImage): Promise<void> {
    const id = crypto.randomUUID();
    const row = {
      id,
      projectId,
      kind,
      mime: image.mime,
      sizeBytes: image.data.length,
      sha256: crypto.createHash('sha256').update(image.data).digest('hex'),
      width: image.width,
      height: image.height,
      createdAt: this.d.clock.now(),
    };
    const final = this.filePath(row);
    const tmp = path.join(this.dir, `${id}.tmp`);
    await fs.promises.mkdir(this.dir, { recursive: true });
    await fs.promises.writeFile(tmp, image.data, { mode: 0o640 });
    await fs.promises.rename(tmp, final);
    let previous: FileRow | undefined;
    try {
      previous = this.d.db.transaction((tx) => {
        const p = tx.select().from(projects).where(eq(projects.id, projectId)).get();
        if (!p) throw notFound();
        const prevId = kind === 'logo_upload' ? p.logoUploadFileId : p.logoFaviconFileId;
        const prev = prevId ? tx.select().from(files).where(eq(files.id, prevId)).get() : undefined;
        tx.insert(files).values(row).run();
        // An upload is meant to be seen: a mode that would hide it switches to "upload".
        const mode: LogoMode | undefined =
          kind === 'logo_upload' && (p.logoMode === 'initials' || p.logoMode === 'favicon')
            ? 'upload'
            : undefined;
        tx.update(projects)
          .set({
            ...(kind === 'logo_upload' ? { logoUploadFileId: id } : { logoFaviconFileId: id }),
            ...(mode ? { logoMode: mode } : {}),
            updatedAt: row.createdAt,
          })
          .where(eq(projects.id, projectId))
          .run();
        if (prev) tx.delete(files).where(eq(files.id, prev.id)).run();
        return prev;
      });
    } catch (err) {
      await fs.promises.rm(final, { force: true });
      throw err;
    }
    if (previous) await this.unlink(previous);
  }

  private async unlink(f: Pick<FileRow, 'id' | 'mime'>) {
    await fs.promises.rm(this.filePath(f), { force: true }).catch((err) => {
      this.d.log.warn({ fileId: f.id, err: { message: String(err?.message) } }, 'logo file not removed');
    });
  }

  // ─── Upload ──────────────────────────────────────────────────────────────

  async upload(projectId: number, buf: Buffer): Promise<void> {
    this.project(projectId);
    if (buf.length === 0) throw badRequest('The file is empty.');
    if (buf.length > MAX_UPLOAD_BYTES) throw fileTooLarge();
    const kind = detectImageType(buf);
    if (!kind || kind === 'ico') {
      throw new AppError(415, 'unsupported_image', 'Use a PNG, JPEG, WebP, GIF or SVG image.');
    }
    let image: ProcessedImage;
    try {
      image = await toLogoWebp(buf, kind);
    } catch (err) {
      if (err instanceof ImageError)
        throw new AppError(400, 'invalid_image', `${err.message} Try another file.`);
      throw err;
    }
    await this.store(projectId, 'logo_upload', image);
  }

  /** Removes the uploaded logo. "Upload" mode falls back to "auto". */
  async removeUpload(projectId: number): Promise<void> {
    const p = this.project(projectId);
    if (!p.logoUploadFileId) return;
    const prev = this.d.db.transaction((tx) => {
      const f = tx.select().from(files).where(eq(files.id, p.logoUploadFileId!)).get();
      tx.update(projects)
        .set({
          logoUploadFileId: null,
          ...(p.logoMode === 'upload' ? { logoMode: 'auto' as const } : {}),
          updatedAt: this.d.clock.now(),
        })
        .where(eq(projects.id, projectId))
        .run();
      if (f) tx.delete(files).where(eq(files.id, f.id)).run();
      return f;
    });
    if (prev) await this.unlink(prev);
  }

  setMode(projectId: number, mode: LogoMode): void {
    const p = this.project(projectId);
    if (mode === 'upload' && !p.logoUploadFileId) {
      throw badRequest('Upload a logo first.', { logoMode: 'No uploaded logo.' });
    }
    if (mode === 'favicon' && !p.logoFaviconFileId) {
      throw badRequest('No favicon has been fetched yet.', { logoMode: 'No favicon.' });
    }
    this.d.db
      .update(projects)
      .set({ logoMode: mode, updatedAt: this.d.clock.now() })
      .where(eq(projects.id, projectId))
      .run();
  }

  // ─── Favicon ─────────────────────────────────────────────────────────────

  /**
   * Discovers and stores the favicon of the project's app URL. Returns false when none was usable,
   * in which case the previous favicon (if any) is kept (§11.3 step 6). One run per project at a time.
   */
  fetchFavicon(projectId: number): Promise<boolean> {
    const running = this.inFlight.get(projectId);
    if (running) return running;
    const run = this.runFetch(projectId).finally(() => this.inFlight.delete(projectId));
    this.inFlight.set(projectId, run);
    return run;
  }

  private async runFetch(projectId: number): Promise<boolean> {
    const p = this.project(projectId);
    if (!p.appUrl) return false;
    let found: Awaited<ReturnType<typeof discoverFavicon>> = null;
    try {
      found = await discoverFavicon(p.appUrl, {
        allowPrivate: this.d.allowPrivateTargets,
        resolver: this.d.resolver,
      });
    } catch (err) {
      const kind = err instanceof FetchFailure ? err.kind : 'unknown';
      this.d.log.info({ projectId, kind }, 'favicon fetch failed');
      return false;
    }
    if (!found) {
      this.d.log.info({ projectId }, 'no usable favicon found');
      return false;
    }
    // The URL may have changed while fetching; a stale result is dropped.
    const now = this.d.db
      .select({ appUrl: projects.appUrl })
      .from(projects)
      .where(eq(projects.id, projectId))
      .get();
    if (!now || now.appUrl !== p.appUrl) return false;
    await this.store(projectId, 'logo_favicon', found.image);
    return true;
  }

  /** Background fetch after the URL is set or changed. Never throws. */
  trigger(projectId: number) {
    if (!this.d.autoFetch) return;
    void this.fetchFavicon(projectId).catch((err) =>
      this.d.log.error(
        { projectId, err: { message: String((err as Error)?.message) } },
        'favicon fetch crashed',
      ),
    );
  }

  /** "Re-fetch favicon": throttled, waits for the result. */
  async refetchNow(projectId: number): Promise<void> {
    const p = this.project(projectId);
    if (!p.appUrl) throw conflict('Add an app URL to fetch its favicon.');
    const now = this.d.clock.now();
    const last = this.lastManual.get(projectId);
    if (!this.inFlight.has(projectId) && last !== undefined && now - last < MANUAL_FAVICON_THROTTLE_MS) {
      throw tooManyRequests('The favicon was fetched a moment ago. Try again in a few seconds.');
    }
    this.lastManual.set(projectId, now);
    const ok = await this.fetchFavicon(projectId);
    if (!ok) {
      throw new AppError(
        422,
        'favicon_not_found',
        p.logoFaviconFileId
          ? 'No usable favicon was found. The previous one is kept.'
          : 'No usable favicon was found at the app URL.',
      );
    }
  }

  /** Resolves once every in-flight favicon fetch has finished (tests, shutdown). */
  async idle() {
    while (this.inFlight.size) await Promise.allSettled([...this.inFlight.values()]);
  }

  // ─── Lifecycle ───────────────────────────────────────────────────────────

  /** Files of a project, read before a delete so they can be removed from disk afterwards. */
  filesOf(projectId: number): FileRow[] {
    return this.d.db.select().from(files).where(eq(files.projectId, projectId)).all();
  }

  async unlinkAll(rows: FileRow[]) {
    for (const f of rows) await this.unlink(f);
  }

  // ─── Serving (§11.6) ─────────────────────────────────────────────────────

  /** null = 404. Missing, not public and not the active logo all look the same to a visitor. */
  serve(fileId: string, isAdmin: boolean, version: string | undefined): ServedLogo | null {
    if (!UUID_RE.test(fileId)) return null;
    const row = this.d.db
      .select({ file: files, project: projects })
      .from(files)
      .innerJoin(projects, eq(projects.id, files.projectId))
      .where(eq(files.id, fileId))
      .get();
    if (!row) return null;
    const { file, project } = row;
    const isPublic = project.isPublic && project.showLogo && resolvedLogoFileId(project) === file.id;
    if (!isPublic && !isAdmin) return null;
    const filePath = this.filePath(file);
    if (!fs.existsSync(filePath)) return null;
    return {
      filePath,
      mime: file.mime,
      cacheControl: !isPublic
        ? 'private, no-store'
        : version === logoVersion(file)
          ? 'public, max-age=86400, immutable'
          : 'public, max-age=300',
    };
  }
}

export const fileTooLarge = () => new AppError(413, 'file_too_large', 'The file is larger than 1 MB.');
