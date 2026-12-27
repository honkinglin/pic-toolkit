/**
 * WASM-backed pipeline. Runs inside a Web Worker (uses OffscreenCanvas /
 * createImageBitmap) but has no worker-specific code, so it can be unit-tested
 * or reused elsewhere.
 */
import { encode as encodeJpeg } from '@jsquash/jpeg';
import { encode as encodePng } from '@jsquash/png';
import { encode as encodeWebp } from '@jsquash/webp';
import { encode as encodeAvif } from '@jsquash/avif';
import { optimise } from '@jsquash/oxipng';
import resize from '@jsquash/resize';
import { MIME, type StillFormat } from './formats';
import { hasSoftAlpha, straightPixels } from './pixels';
import { traceImageData, type TraceOptions } from './trace';
import { fitToSize, targetSize } from './target';

export { targetSize };

/** An encoded file, or already-decoded pixels (an ImageBitmap is transferred to the worker, not copied). */
export type JobSource = Blob | ImageBitmap;

export interface EncodeJob {
  kind: 'encode';
  file: JobSource;
  format: StillFormat;
  /** 0–1 (jpeg/webp/avif). */
  quality?: number;
  /** webp: keep every pixel exactly; `quality` is ignored. */
  lossless?: boolean;
  width?: number;
  height?: number;
  /** CSS color used to flatten transparency; jpeg defaults to white. */
  background?: string;
  /** Run OxiPNG on PNG output (slower, smaller). Default true. */
  optimize?: boolean;
}

export interface RenderJob {
  kind: 'render';
  file: Blob;
  size: number;
  /** Fraction of padding on each side, 0–0.4. */
  padding?: number;
  background?: string;
  optimize?: boolean;
}

/** Loads and initialises a codec's WASM without doing real work. */
export interface WarmupJob {
  kind: 'warmup';
  format: StillFormat;
}

/** Bitmap → SVG. Large inputs are traced at reduced size and scaled back up. */
export interface TraceJob extends TraceOptions {
  kind: 'trace';
  file: Blob;
  /** Longest side used for tracing, px. Default 1200. */
  maxSize?: number;
}

/** Encode under a byte budget: highest quality that fits, scaling down only if needed. */
export interface FitJob extends Omit<EncodeJob, 'kind' | 'quality' | 'lossless'> {
  kind: 'fit';
  maxBytes: number;
}

export type Job = EncodeJob | RenderJob | WarmupJob | TraceJob | FitJob;
export interface JobResult {
  data: ArrayBuffer; mime: string; width: number; height: number;
  /** fit jobs: the quality used (0–1) and whether the budget was met. */
  quality?: number; fits?: boolean;
}

/**
 * Most pixels drawn on one canvas. Safari on iPhones leaves larger ones blank: 16.7 million up to iOS 17,
 * 67 million since, while their cameras take 24 and 48 million.
 */
const CANVAS_PIXELS = 16_777_216;

export async function decodeToImageData(file: JobSource): Promise<ImageData> {
  const bmp = file instanceof Blob ? await createImageBitmap(file) : file;
  try {
    const { width, height } = bmp;
    const rows = Math.min(height, Math.max(1, Math.floor(CANVAS_PIXELS / width)));
    const ctx = new OffscreenCanvas(width, rows).getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(bmp, 0, 0);
    if (rows === height) return ctx.getImageData(0, 0, width, height);
    // Too big for one canvas: read it in strips.
    const out = new ImageData(width, height);
    for (let y = 0; y < height; y += rows) {
      if (y) { ctx.clearRect(0, 0, width, rows); ctx.drawImage(bmp, 0, -y); }
      out.data.set(ctx.getImageData(0, 0, width, Math.min(rows, height - y)).data, y * width * 4);
    }
    return out;
  } finally {
    bmp.close();
  }
}

/** Composite RGBA onto an opaque RGB color (in place). */
export function flatten(img: ImageData, [r, g, b]: [number, number, number]): ImageData {
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3]! / 255;
    if (a === 1) continue;
    d[i] = Math.round(d[i]! * a + r * (1 - a));
    d[i + 1] = Math.round(d[i + 1]! * a + g * (1 - a));
    d[i + 2] = Math.round(d[i + 2]! * a + b * (1 - a));
    d[i + 3] = 255;
  }
  return img;
}

export function parseColor(css: string): [number, number, number] {
  const c = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })!;
  c.fillStyle = css;
  c.fillRect(0, 0, 1, 1);
  const p = c.getImageData(0, 0, 1, 1).data;
  return [p[0]!, p[1]!, p[2]!];
}

/** Without loss, `quality` is how hard the encoder tries to make the file small. */
export const LOSSLESS_WEBP = { lossless: 1, quality: 75 };

async function encodePixels(img: ImageData, format: EncodeJob['format'], quality = 0.8, optimize = true, lossless = false): Promise<ArrayBuffer> {
  const q = Math.round(quality * 100);
  switch (format) {
    case 'jpeg': return encodeJpeg(img, { quality: q });
    case 'webp': return encodeWebp(img, lossless ? LOSSLESS_WEBP : { quality: q });
    case 'avif': return encodeAvif(img, { quality: q, speed: 8 });
    case 'png': {
      const png = await encodePng(img);
      return optimize ? optimise(png, { level: 2 }) : png;
    }
  }
}

export async function runEncode(job: EncodeJob): Promise<JobResult> {
  let img = await decodeToImageData(job.file);
  // Formats without loss promise the same pixels: read half-transparent ones exactly.
  if (job.file instanceof Blob && (job.format === 'png' || (job.format === 'webp' && job.lossless)) && hasSoftAlpha(img)) img = (await straightPixels(job.file)) ?? img;
  const [w, h] = targetSize(img.width, img.height, job.width, job.height);
  if (w !== img.width || h !== img.height) img = await resize(img, { width: w, height: h, method: 'lanczos3' });
  if (job.format === 'jpeg' || job.background) flatten(img, parseColor(job.background ?? '#ffffff'));
  const data = await encodePixels(img, job.format, job.quality, job.optimize, job.lossless);
  return { data, mime: MIME[job.format], width: w, height: h };
}

export async function runFit(job: FitJob): Promise<JobResult> {
  let base = await decodeToImageData(job.file);
  const [w0, h0] = targetSize(base.width, base.height, job.width, job.height);
  if (w0 !== base.width || h0 !== base.height) base = await resize(base, { width: w0, height: h0, method: 'lanczos3' });
  if (job.format === 'jpeg' || job.background) flatten(base, parseColor(job.background ?? '#ffffff'));
  const sized = new Map<number, ImageData>();
  const at = async (scale: number) => {
    if (scale === 1) return base;
    let img = sized.get(scale);
    if (!img) {
      img = await resize(base, { width: Math.max(1, Math.round(w0 * scale)), height: Math.max(1, Math.round(h0 * scale)), method: 'lanczos3' });
      sized.set(scale, img);
    }
    return img;
  };
  const r = await fitToSize(async (q, scale) => encodePixels(await at(scale), job.format, q, job.optimize), job.maxBytes, {
    lossy: job.format !== 'png',
    // AVIF is slow to encode: search a narrower, coarser range.
    ...(job.format === 'avif' ? { minQuality: 25, maxQuality: 85 } : {}),
  });
  const img = await at(r.scale);
  return { data: r.data, mime: MIME[job.format], width: img.width, height: img.height, quality: r.quality / 100, fits: r.fits };
}

/** Fit the image inside a square canvas (with optional padding/background) and encode as PNG. */
export async function runRender(job: RenderJob): Promise<JobResult> {
  const bmp = await createImageBitmap(job.file);
  const s = job.size;
  const canvas = new OffscreenCanvas(s, s);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  if (job.background) { ctx.fillStyle = job.background; ctx.fillRect(0, 0, s, s); }
  const box = s * (1 - 2 * (job.padding ?? 0));
  const scale = Math.min(box / bmp.width, box / bmp.height);
  const w = bmp.width * scale, h = bmp.height * scale;
  // Downscale in steps for quality: browsers' single-pass drawImage aliases badly at large ratios.
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, (s - w) / 2, (s - h) / 2, w, h);
  bmp.close();
  const img = ctx.getImageData(0, 0, s, s);
  const png = await encodePng(img);
  const data = job.optimize === false ? png : await optimise(png, { level: 2 });
  return { data, mime: MIME.png, width: s, height: s };
}

export async function runWarmup(job: WarmupJob): Promise<JobResult> {
  const px = new ImageData(new Uint8ClampedArray([255, 255, 255, 255]), 1, 1);
  await encodePixels(px, job.format, 0.5, true);
  return { data: new ArrayBuffer(0), mime: '', width: 0, height: 0 };
}

const SVG_MIME = 'image/svg+xml';

export async function runTrace(job: TraceJob): Promise<JobResult> {
  const bmp = await createImageBitmap(job.file);
  const { width, height } = bmp;
  const k = Math.min(1, (job.maxSize ?? 1200) / Math.max(width, height));
  const w = Math.max(1, Math.round(width * k));
  const h = Math.max(1, Math.round(height * k));
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const svg = traceImageData(ctx.getImageData(0, 0, w, h), { ...job, scale: 1 / k });
  const data = new TextEncoder().encode(svg).buffer as ArrayBuffer;
  return { data, mime: SVG_MIME, width, height };
}

export function runJob(job: Job): Promise<JobResult> {
  switch (job.kind) {
    case 'encode': return runEncode(job);
    case 'render': return runRender(job);
    case 'warmup': return runWarmup(job);
    case 'trace': return runTrace(job);
    case 'fit': return runFit(job);
  }
}
