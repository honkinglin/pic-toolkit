import type { JobResult } from './codec';
import { convertAnimated } from './animated';
import { EXTENSION, type OutputFormat, type StillFormat } from './formats';
import { isAnimated } from './gif-client';
import { buildIco } from './ico';
import { prepareSource } from './image';
import { getPool } from './pool';
import type { ToneSpec } from './tone';

export interface ConvertOptions {
  format: OutputFormat;
  quality?: number;
  /** WebP: keep every pixel exactly (ignores `quality`; not with `maxBytes`). */
  lossless?: boolean;
  width?: number;
  height?: number;
  background?: string;
  optimize?: boolean;
  /** Filter and color adjustments. Moving pictures: the first frame only. Not with `maxBytes`, GIF or ICO. */
  tone?: ToneSpec;
  /** Called when a worker actually starts on this file (it was queued until then). */
  onStart?: () => void;
  /** Cancels the conversion (rejects with an AbortError). */
  signal?: AbortSignal;
  /** Byte budget: pick the best quality under it (scaling down if needed). Ignores `quality`. Not for ico. */
  maxBytes?: number;
  /** SVG input is drawn at this many pixels on its longer side (default 1024). */
  svgSize?: number;
}

export interface ConvertResult {
  blob: Blob; width: number; height: number; extension: string;
  /** With maxBytes: quality used (0–1) and whether the budget was met. */
  quality?: number; fits?: boolean;
}

const ICO_LADDER = [16, 24, 32, 48, 64, 128, 256];

/** High-level, worker-backed conversion used by the web app. */
export async function convertFile(file: File, opts: ConvertOptions): Promise<ConvertResult> {
  // GIF, and moving pictures to WebP (the only other animated format written here): every frame.
  if (opts.format === 'gif' || (opts.format === 'webp' && !opts.tone && await isAnimated(file))) return convertAnimated(file, opts.format, opts);
  const pool = getPool();
  // Resizing an SVG: draw it at the target size, not at the default and then scale up (blurry).
  const svgSize = opts.svgSize ?? (opts.width || opts.height ? Math.max(opts.width ?? 0, opts.height ?? 0) : undefined);
  const source = await prepareSource(file, svgSize);
  const { signal } = opts;
  if (opts.format === 'ico') {
    const rendered = await Promise.all(
      ICO_LADDER.map((size, i) => pool.run({ kind: 'render', file: source, size, background: opts.background, optimize: false }, { onStart: i === 0 ? opts.onStart : undefined, signal })),
    );
    const blob = buildIco(rendered.map((r: JobResult, i) => ({ size: ICO_LADDER[i]!, data: new Uint8Array(r.data) })));
    return { blob, width: 256, height: 256, extension: EXTENSION.ico };
  }
  const common = { file: source, format: opts.format, width: opts.width, height: opts.height, background: opts.background, optimize: opts.optimize };
  const r = await pool.run(
    opts.maxBytes ? { kind: 'fit', ...common, maxBytes: opts.maxBytes } : { kind: 'encode', ...common, quality: opts.quality, lossless: opts.lossless, tone: opts.tone },
    { onStart: opts.onStart, signal },
  );
  return { blob: new Blob([r.data], { type: r.mime }), width: r.width, height: r.height, extension: EXTENSION[opts.format], quality: r.quality, fits: r.fits };
}

/**
 * Encode pixels that are already decoded (e.g. a rendered PDF page) without a PNG round trip.
 * The bitmap is transferred to the worker and is unusable afterwards.
 */
export async function encodeBitmap(
  bitmap: ImageBitmap,
  opts: { format: StillFormat; quality?: number; background?: string; optimize?: boolean; signal?: AbortSignal },
): Promise<Blob> {
  const r = await getPool().run(
    { kind: 'encode', file: bitmap, format: opts.format, quality: opts.quality, background: opts.background, optimize: opts.optimize },
    { signal: opts.signal },
  );
  return new Blob([r.data], { type: r.mime });
}

export interface TraceFileOptions {
  mode: 'color' | 'bw';
  colors?: number;
  detail?: number;
  maxSize?: number;
}

export interface TraceFileResult { svg: string; blob: Blob; width: number; height: number; paths: number }

/** Worker-backed PNG/JPG/… → SVG. */
export async function traceFile(file: File, opts: TraceFileOptions): Promise<TraceFileResult> {
  const source = await prepareSource(file, 1600);
  const r = await getPool().run({ kind: 'trace', file: source, ...opts });
  const svg = new TextDecoder().decode(r.data);
  return { svg, blob: new Blob([svg], { type: 'image/svg+xml' }), width: r.width, height: r.height, paths: (svg.match(/<path /g) ?? []).length };
}

import { jpegOrientation, type PdfPage } from './pdf';
import { loadImage } from './image';

/**
 * Bytes ready to embed in a PDF. `original` keeps JPEG/PNG untouched (re-encoding only formats
 * PDF can't hold, or rotated JPEGs); `compact` re-encodes as JPEG q80 capped at `maxSide` px.
 */
export async function preparePdfPage(file: File, mode: 'original' | 'compact', maxSide = 2480, signal?: AbortSignal): Promise<PdfPage> {
  signal?.throwIfAborted();
  const img = await loadImage(file);
  const { width, height } = img;
  img.close();
  const toPage = async (r: ConvertResult): Promise<PdfPage> =>
    ({ bytes: new Uint8Array(await r.blob.arrayBuffer()), kind: r.extension === 'jpg' ? 'jpg' : 'png', width: r.width, height: r.height });
  if (mode === 'compact') {
    const k = Math.min(1, maxSide / Math.max(width, height));
    return toPage(await convertFile(file, { format: 'jpeg', quality: 0.8, width: Math.round(width * k), height: Math.round(height * k), signal }));
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (file.type === 'image/jpeg' && jpegOrientation(bytes) === 1) return { bytes, kind: 'jpg', width, height };
  if (file.type === 'image/png') return { bytes, kind: 'png', width, height };
  const jpeg = file.type === 'image/jpeg';
  return toPage(await convertFile(file, { format: jpeg ? 'jpeg' : 'png', quality: 0.95, optimize: false, signal }));
}
