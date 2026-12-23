// Logo image handling (ROADMAP §11.2, §11.3): type detection from magic bytes, the sharp
// pipeline (always a 256 px WebP, metadata stripped) and the ICO directory parser.
import sharp from 'sharp';

export const LOGO_SIZE = 256;
export const MAX_UPLOAD_BYTES = 1024 * 1024;
export const MAX_RAW_ICO_BYTES = 256 * 1024;
const MAX_INPUT_PIXELS = 4096 * 4096;
/** Icons this small or smaller are upscaled with nearest-neighbour, so they stay crisp. */
const PIXEL_ART_MAX = 32;

export type ImageKind = 'png' | 'jpeg' | 'webp' | 'gif' | 'svg' | 'ico';

const startsWith = (buf: Buffer, bytes: number[], offset = 0) =>
  buf.length >= offset + bytes.length && bytes.every((b, i) => buf[offset + i] === b);

/** The text after the first `marker`, or '' when it is missing. */
function after(s: string, marker: string) {
  const i = s.indexOf(marker);
  return i < 0 ? '' : s.slice(i + marker.length);
}

/** Strips the XML prolog (BOM, declaration, comments, doctype, whitespace) and checks for an `<svg` root. */
function isSvg(buf: Buffer): boolean {
  let s = buf.subarray(0, 4096).toString('utf8');
  if (s.charCodeAt(0) === 0xfeff) s = s.slice(1);
  for (;;) {
    const before = s;
    s = s.trimStart();
    if (s.startsWith('<?')) s = after(s, '?>');
    else if (s.startsWith('<!--')) s = after(s, '-->');
    else if (/^<!doctype/i.test(s)) s = after(s, '>');
    if (s === before) break;
  }
  return /^<svg[\s>/]/i.test(s);
}

/** Detects the type from magic bytes only. The extension and client MIME type are never trusted. */
export function detectImageType(buf: Buffer): ImageKind | null {
  if (startsWith(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (startsWith(buf, [0xff, 0xd8, 0xff])) return 'jpeg';
  if (startsWith(buf, [0x52, 0x49, 0x46, 0x46]) && startsWith(buf, [0x57, 0x45, 0x42, 0x50], 8))
    return 'webp';
  if (startsWith(buf, [0x47, 0x49, 0x46, 0x38]) && (buf[4] === 0x37 || buf[4] === 0x39) && buf[5] === 0x61)
    return 'gif';
  if (startsWith(buf, [0x00, 0x00, 0x01, 0x00])) return 'ico';
  if (isSvg(buf)) return 'svg';
  return null;
}

export interface IcoEntry {
  width: number;
  height: number;
  size: number;
  offset: number;
  isPng: boolean;
}

/** Parses the ICO directory. Returns null when the structure is invalid. */
export function parseIco(buf: Buffer): IcoEntry[] | null {
  if (buf.length < 6 || buf.readUInt16LE(0) !== 0 || buf.readUInt16LE(2) !== 1) return null;
  const count = buf.readUInt16LE(4);
  if (count === 0 || buf.length < 6 + count * 16) return null;
  const entries: IcoEntry[] = [];
  for (let i = 0; i < count; i++) {
    const at = 6 + i * 16;
    const size = buf.readUInt32LE(at + 8);
    const offset = buf.readUInt32LE(at + 12);
    if (size === 0 || offset + size > buf.length) return null;
    entries.push({
      width: buf[at] || 256,
      height: buf[at + 1] || 256,
      size,
      offset,
      isPng: startsWith(buf, [0x89, 0x50, 0x4e, 0x47], offset),
    });
  }
  return entries;
}

/** The largest embedded PNG of an ICO, or null when it has none. */
export function largestIcoPng(buf: Buffer): Buffer | null {
  const png = (parseIco(buf) ?? [])
    .filter((e) => e.isPng)
    .sort((a, b) => b.width * b.height - a.width * a.height)[0];
  return png ? buf.subarray(png.offset, png.offset + png.size) : null;
}

export class ImageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ImageError';
  }
}

export interface ProcessedImage {
  data: Buffer;
  mime: 'image/webp' | 'image/x-icon';
  ext: 'webp' | 'ico';
  width: number;
  height: number;
}

/** PNG/JPEG/WebP/GIF (first frame)/SVG → 256 px WebP. SVG is rasterised by librsvg. */
export async function toLogoWebp(buf: Buffer, kind: Exclude<ImageKind, 'ico'>): Promise<ProcessedImage> {
  const base = { limitInputPixels: MAX_INPUT_PIXELS, animated: false, failOn: 'error' as const };
  try {
    const meta = await sharp(buf, base).metadata();
    const w = meta.width ?? 0;
    const h = meta.height ?? 0;
    if (!w || !h) throw new ImageError('The image has no dimensions.');
    // Vector input: render at a density that yields at least 256 px, instead of upscaling a raster.
    const density =
      kind === 'svg' ? Math.min(2400, Math.max(72, Math.ceil((72 * LOGO_SIZE) / Math.max(w, h)))) : undefined;
    const pixelArt = kind !== 'svg' && Math.max(w, h) <= PIXEL_ART_MAX;
    const data = await sharp(buf, { ...base, ...(density ? { density } : {}) })
      .resize(LOGO_SIZE, LOGO_SIZE, {
        fit: 'contain',
        background: { r: 0, g: 0, b: 0, alpha: 0 },
        kernel: pixelArt ? 'nearest' : 'lanczos3',
      })
      .webp({ quality: 90 })
      .toBuffer();
    return { data, mime: 'image/webp', ext: 'webp', width: LOGO_SIZE, height: LOGO_SIZE };
  } catch (err) {
    if (err instanceof ImageError) throw err;
    throw new ImageError('The image could not be read.');
  }
}

/** ICO: the largest embedded PNG goes through the WebP pipeline; otherwise the raw ICO is kept (≤ 256 KiB). */
export async function icoToLogo(buf: Buffer): Promise<ProcessedImage> {
  const entries = parseIco(buf);
  if (!entries) throw new ImageError('Invalid ICO file.');
  const png = largestIcoPng(buf);
  if (png) {
    try {
      return await toLogoWebp(png, 'png');
    } catch {
      // fall through to the raw ICO
    }
  }
  if (buf.length > MAX_RAW_ICO_BYTES) throw new ImageError('The ICO file is too large.');
  const largest = entries.sort((a, b) => b.width * b.height - a.width * a.height)[0]!;
  return { data: buf, mime: 'image/x-icon', ext: 'ico', width: largest.width, height: largest.height };
}
