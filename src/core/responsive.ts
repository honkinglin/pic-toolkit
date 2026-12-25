/**
 * Responsive pictures for websites: one image as several widths in modern formats plus one JPG/PNG for old
 * browsers, and the <picture> code that lets each visitor's browser download only the file that suits it.
 */
import type { JobResult } from './codec';
import { EXTENSION } from './formats';
import { loadImage, prepareSource } from './image';
import { getPool } from './pool';

export const PACK_WIDTHS = [320, 480, 640, 960, 1280, 1920, 2560] as const;
export type PackFormat = 'avif' | 'webp';
/** Best compression first: browsers take the first <source> they support. */
export const PACK_FORMATS: readonly PackFormat[] = ['avif', 'webp'];
/** Widest JPG/PNG made for old browsers; one is enough. */
const FALLBACK_WIDTH = 1280;

export interface PackFile { name: string; format: PackFormat | 'jpeg' | 'png'; width: number; height: number; blob: Blob }
export interface ImagePack {
  /** One per format and width, in the order of the code. */
  sources: PackFile[];
  fallback: PackFile;
}

/** Widths to make: never wider than the picture; where one asked for is, the picture's own width takes its place. */
export function planWidths(natural: number, wanted: readonly number[]): number[] {
  const w = new Set(wanted.map((x) => Math.min(x, natural)));
  return [...(w.size ? w : [natural])].sort((a, b) => a - b);
}

/** File name without extension, safe in a URL and in srcset (no spaces, commas or reserved characters). */
export function webName(file: string): string {
  return file.replace(/\.[^.]+$/, '').normalize('NFC').replace(/[^\p{L}\p{M}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'image';
}

/** The same names with -2, -3… where one is taken already. */
export function uniqueNames(names: string[]): string[] {
  const used = new Set<string>();
  return names.map((n) => {
    let out = n;
    for (let i = 2; used.has(out); i++) out = `${n}-${i}`;
    used.add(out);
    return out;
  });
}

/**
 * The slider's quality for each encoder. The same number means a finer and bigger picture in AVIF than in
 * WebP; this curve gives about the same likeness (SSIM) on photos and screenshots: 60 → 53, 75 → 58, 90 → 82.
 */
export function packQuality(format: PackFormat | 'jpeg', q: number): number {
  if (format !== 'avif') return q;
  return q > 0.75 ? Math.min(1, 0.58 + (q - 0.75) * 1.6) : 0.58 * (q / 0.75) ** 0.4;
}

export interface PackOptions {
  /** Base of the file names, see webName. */
  name: string;
  widths: readonly number[];
  formats: readonly PackFormat[];
  /** 0–1 */
  quality: number;
  signal?: AbortSignal;
  /** Called as each file is finished. */
  onFile?: (done: number, total: number) => void;
}

/** Worker-backed. Moving pictures give their first frame. */
export async function makeImagePack(file: File, opts: PackOptions): Promise<ImagePack> {
  const { signal } = opts;
  signal?.throwIfAborted();
  let source: Blob = file;
  if (file.type === 'image/svg+xml' || /\.svg$/i.test(file.name)) {
    // No pixel size of its own: draw it as wide as the widest file.
    const svg = await loadImage(file);
    svg.close();
    source = await prepareSource(file, Math.max(...opts.widths) * Math.max(1, svg.height / svg.width));
  } else source = await prepareSource(file);
  const img = await loadImage(source);
  const natural = img.width;
  let clear: boolean;
  try { clear = source.type !== 'image/jpeg' && hasTransparency(img.source, img.width, img.height); } finally { img.close(); }

  const widths = planWidths(natural, opts.widths);
  const fallbackWidth = [...widths].reverse().find((w) => w <= FALLBACK_WIDTH) ?? widths[0]!;
  const plan: { format: PackFile['format']; width: number }[] = [
    ...PACK_FORMATS.filter((f) => opts.formats.includes(f)).flatMap((format) => widths.map((width) => ({ format, width }))),
    { format: clear ? 'png' : 'jpeg', width: fallbackWidth },
  ];
  let done = 0;
  const files = await Promise.all(plan.map(async ({ format, width }): Promise<PackFile> => {
    const r: JobResult = await getPool().run({ kind: 'encode', file: source, format, width, quality: format === 'png' ? undefined : packQuality(format, opts.quality) }, { signal });
    opts.onFile?.(++done, plan.length);
    return { name: `${opts.name}-${r.width}.${EXTENSION[format]}`, format, width: r.width, height: r.height, blob: new Blob([r.data], { type: r.mime }) };
  }));
  return { sources: files.slice(0, -1), fallback: files[files.length - 1]! };
}

function hasTransparency(source: CanvasImageSource, w: number, h: number): boolean {
  const k = Math.min(1, 2048 / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * k)); canvas.height = Math.max(1, Math.round(h * k));
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  for (let i = 3; i < data.length; i += 4) if (data[i]! < 250) return true;
  return false;
}

const attr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

export interface PictureOptions {
  /** Where the files will be on the site, e.g. /images/ */
  path?: string;
  /** Widest the picture is shown, in CSS pixels; without it, the full width of the window. */
  shownWidth?: number;
  /** Load when scrolled near (true), or first, for the main picture at the top of a page. */
  lazy?: boolean;
}

type Described = Pick<PackFile, 'name' | 'format' | 'width' | 'height'>;

export function pictureHtml(pack: { sources: Described[]; fallback: Described }, { path = '', shownWidth, lazy = true }: PictureOptions = {}): string {
  const dir = path.trim() && path.trim().replace(/\/*$/, '/');
  // Spaces and commas would split a srcset.
  const url = (f: Described) => attr((dir + f.name).replace(/[\s,]/g, encodeURIComponent));
  const all = [...pack.sources, pack.fallback];
  const largest = all.reduce((a, b) => (b.width > a.width ? b : a));
  const shown = shownWidth ? Math.min(shownWidth, largest.width) : undefined;
  const sizes = shown ? `(min-width: ${shown}px) ${shown}px, 100vw` : '100vw';
  // Width and height keep the place free while loading, so the page doesn't jump.
  const width = shown ?? largest.width, height = Math.max(1, Math.round((largest.height * width) / largest.width));
  const lines = PACK_FORMATS.flatMap((format) => {
    const set = pack.sources.filter((f) => f.format === format);
    return set.length ? [
      `  <source type="image/${format}" sizes="${sizes}"`,
      `    srcset="${set.map((f) => `${url(f)} ${f.width}w`).join(',\n            ')}">`,
    ] : [];
  });
  return ['<picture>', ...lines,
    `  <img src="${url(pack.fallback)}" alt="" width="${width}" height="${height}"`,
    `    ${lazy ? 'loading="lazy" decoding="async"' : 'fetchpriority="high"'} style="max-width: 100%; height: auto">`,
    '</picture>'].join('\n');
}
