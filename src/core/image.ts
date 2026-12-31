import { canvasScale } from './canvas-limit';
import { heicToJpeg, isHeic } from './heic';

export interface LoadedImage {
  source: CanvasImageSource;
  width: number;
  height: number;
  close(): void;
}

/** Decode any browser-supported image (png/jpg/webp/gif/bmp/avif/svg). */
export async function loadImage(file: Blob): Promise<LoadedImage> {
  if (await isHeic(file)) file = await heicToJpeg(file);
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    // SVGs without intrinsic size report 0; fall back to a sane default.
    const width = img.naturalWidth || 512;
    const height = img.naturalHeight || 512;
    return { source: img, width, height, close: () => URL.revokeObjectURL(url) };
  } catch (e) {
    URL.revokeObjectURL(url);
    throw new Error('Unable to decode image', { cause: e });
  }
}

export interface RenderOptions {
  width: number;
  height: number;
  /** Fill color drawn under the image. Required for opaque formats. */
  background?: string;
  /** contain = letterbox, cover = crop, stretch = distort. Default contain. */
  fit?: 'contain' | 'cover' | 'stretch';
  /** Extra transparent/background padding as fraction of size (0–0.4). */
  padding?: number;
}

export function renderToCanvas(img: LoadedImage, opts: RenderOptions): HTMLCanvasElement {
  const { width, height, background, fit = 'contain', padding = 0 } = opts;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D not available');
  ctx.imageSmoothingQuality = 'high';
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, width, height);
  }
  const boxW = width * (1 - padding * 2);
  const boxH = height * (1 - padding * 2);
  const ox = (width - boxW) / 2;
  const oy = (height - boxH) / 2;
  if (fit === 'stretch') {
    ctx.drawImage(img.source, ox, oy, boxW, boxH);
  } else {
    const scale =
      fit === 'cover' ? Math.max(boxW / img.width, boxH / img.height) : Math.min(boxW / img.width, boxH / img.height);
    const w = img.width * scale;
    const h = img.height * scale;
    ctx.save();
    ctx.beginPath();
    ctx.rect(ox, oy, boxW, boxH);
    ctx.clip();
    ctx.drawImage(img.source, ox + (boxW - w) / 2, oy + (boxH - h) / 2, w, h);
    ctx.restore();
  }
  return canvas;
}

/**
 * Workers cannot decode SVG, so vector input is rasterized on the main thread
 * into a PNG blob first. Other formats are passed through untouched.
 */
export async function prepareSource(file: Blob & { name?: string }, svgSize = 1024): Promise<Blob> {
  if (await isHeic(file)) return heicToJpeg(file);
  const isSvg = file.type === 'image/svg+xml' || /\.svg$/i.test(file.name ?? '');
  if (!isSvg) return file;
  const img = await loadImage(file);
  try {
    const scale = svgSize / Math.max(img.width, img.height);
    const canvas = renderToCanvas(img, { width: Math.round(img.width * scale), height: Math.round(img.height * scale), fit: 'stretch' });
    return await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('SVG rasterize failed'))), 'image/png'));
  } finally {
    img.close();
  }
}

import { orientedSize, type Orientation, type Rect } from './transform';

/**
 * Draw the image rotated by multiples of 90° and flipped (flips apply to the rotated result).
 * Smaller than the image where the device can't draw one canvas of its size.
 */
export function orientToCanvas(img: LoadedImage, o: Orientation): HTMLCanvasElement {
  const k = canvasScale(img.width, img.height);
  const iw = Math.max(1, Math.round(img.width * k)), ih = Math.max(1, Math.round(img.height * k));
  const [w, h] = orientedSize(iw, ih, o.rotation);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D not available');
  ctx.imageSmoothingQuality = 'high';
  ctx.translate(w / 2, h / 2);
  ctx.scale(o.flipH ? -1 : 1, o.flipV ? -1 : 1);
  ctx.rotate((o.rotation * Math.PI) / 180);
  ctx.drawImage(img.source, -iw / 2, -ih / 2, iw, ih);
  return canvas;
}

/** Copy `rect` out of a canvas; `ellipse` leaves the corners transparent. */
export function cropToCanvas(src: HTMLCanvasElement, rect: Rect, ellipse = false): HTMLCanvasElement {
  const x = Math.round(rect.x), y = Math.round(rect.y);
  const w = Math.max(1, Math.round(rect.w)), h = Math.max(1, Math.round(rect.h));
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d')!;
  if (ellipse) {
    ctx.beginPath();
    ctx.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
    ctx.clip();
  }
  ctx.drawImage(src, x, y, w, h, 0, 0, w, h);
  return out;
}

import type { MergeLayoutResult } from './merge';

/** Paint a computed merge layout. `scale` shrinks the whole canvas (previews, size limits). */
export function renderMerge(images: LoadedImage[], layout: MergeLayoutResult, scale: number, background?: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(layout.width * scale));
  canvas.height = Math.max(1, Math.round(layout.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D not available');
  ctx.imageSmoothingQuality = 'high';
  if (background) { ctx.fillStyle = background; ctx.fillRect(0, 0, canvas.width, canvas.height); }
  for (const p of layout.placements) {
    const img = images[p.index];
    if (img) ctx.drawImage(img.source, Math.round(p.x * scale), Math.round(p.y * scale), Math.max(1, Math.round(p.w * scale)), Math.max(1, Math.round(p.h * scale)));
  }
  return canvas;
}

import { anchorCenter, rotatedBox, tileGrid, unitOf, type WatermarkSpec } from './watermark';

const WM_FONT = '"Geist Variable", system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';

/** Draw `img` with a text or logo watermark. `scale` renders a smaller copy (previews). */
export function renderWatermark(img: LoadedImage, spec: WatermarkSpec, logo: LoadedImage | null, scale = 1): HTMLCanvasElement {
  const W = Math.max(1, Math.round(img.width * scale)), H = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D not available');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img.source, 0, 0, W, H);

  const u = unitOf(W, H);
  let mw: number, mh: number;
  let draw: () => void;
  if (spec.kind === 'text') {
    const text = spec.text.trim();
    if (!text) return canvas;
    const px = Math.max(4, spec.size * u);
    ctx.font = `${spec.bold ? 700 : 400} ${px}px ${WM_FONT}`;
    mw = ctx.measureText(text).width;
    mh = px * 1.2;
    draw = () => {
      ctx.fillStyle = spec.color;
      if (spec.shadow) { ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = px * 0.15; ctx.shadowOffsetY = px * 0.04; }
      ctx.fillText(text, 0, 0);
      ctx.shadowColor = 'transparent';
    };
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
  } else {
    if (!logo) return canvas;
    mw = Math.max(4, spec.size * u * 2.5); // logos read smaller than text at the same %, so scale up
    mh = (mw * logo.height) / logo.width;
    draw = () => {
      if (spec.shadow) { ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = mw * 0.04; }
      ctx.drawImage(logo.source, -mw / 2, -mh / 2, mw, mh);
      ctx.shadowColor = 'transparent';
    };
  }

  const rad = (spec.rotation * Math.PI) / 180;
  ctx.globalAlpha = spec.opacity;
  if (spec.position === 'tile') {
    const gap = Math.max(mw, mh) * spec.spacing;
    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.rotate(rad);
    for (const p of tileGrid(W, H, mw + gap, mh + gap)) {
      ctx.save(); ctx.translate(p.x, p.y); draw(); ctx.restore();
    }
    ctx.restore();
  } else {
    const box = rotatedBox(mw, mh, spec.rotation);
    const c = anchorCenter(W, H, box.w, box.h, spec.position, spec.margin * u);
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate(rad);
    draw();
    ctx.restore();
  }
  ctx.globalAlpha = 1;
  return canvas;
}

import { ProfileBuilder, type Part, type RowProfile } from './stitch';

/** A picture's row profile at `width`, read in strips: long screenshots don't fit one canvas on every phone. */
export function profileImage(img: LoadedImage, width: number): RowProfile {
  const height = Math.max(1, Math.round((img.height * width) / img.width));
  const strip = Math.min(1024, height);
  const c = document.createElement('canvas');
  c.width = width; c.height = strip;
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g) throw new Error('Canvas 2D not available');
  const b = new ProfileBuilder(width, height);
  for (let y = 0; y < height; y += strip) {
    g.fillStyle = '#fff'; g.fillRect(0, 0, width, strip);
    g.drawImage(img.source, 0, -y, width, height);
    b.add(g.getImageData(0, 0, width, Math.min(strip, height - y)).data, y);
  }
  c.width = c.height = 0;
  return b.done();
}

/** Draw the parts below each other, all pictures scaled to `width`; `scale` shrinks the whole (canvas limits). */
export function renderParts(images: LoadedImage[], parts: Part[], width: number, scale: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  const total = parts.reduce((s, p) => s + p.bottom - p.top, 0);
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(total * scale));
  const g = canvas.getContext('2d');
  if (!g) throw new Error('Canvas 2D not available');
  g.imageSmoothingQuality = 'high';
  let y = 0;
  parts.forEach((p, i) => {
    const img = images[i]!, h = p.bottom - p.top;
    if (h <= 0) return;
    const k = img.width / width, y0 = Math.round(y * scale), y1 = Math.round((y + h) * scale);
    g.drawImage(img.source, 0, p.top * k, img.width, h * k, 0, y0, canvas.width, y1 - y0);
    y += h;
  });
  return canvas;
}

import { coverCrop, type PhotoView } from './collage';

export interface CollagePhoto { source: CanvasImageSource; width: number; height: number; view: PhotoView }

/** Paint a collage: each photo fills its cell, corners rounded. `scale` turns layout units into pixels. */
export function renderCollage(photos: CollagePhoto[], cells: Rect[], frame: { width: number; height: number; radius: number }, scale: number, background?: string, canvas = document.createElement('canvas')): HTMLCanvasElement {
  canvas.width = Math.max(1, Math.round(frame.width * scale));
  canvas.height = Math.max(1, Math.round(frame.height * scale));
  const g = canvas.getContext('2d');
  if (!g) throw new Error('Canvas 2D not available');
  g.imageSmoothingQuality = 'high';
  if (background) { g.fillStyle = background; g.fillRect(0, 0, canvas.width, canvas.height); }
  cells.forEach((c, i) => {
    const p = photos[i];
    if (!p) return;
    // Whole pixels, so that photos without a gap meet without a seam.
    const x = Math.round(c.x * scale), y = Math.round(c.y * scale), w = Math.max(1, Math.round((c.x + c.w) * scale) - x), h = Math.max(1, Math.round((c.y + c.h) * scale) - y);
    const s = coverCrop(p.width, p.height, { w, h }, p.view), r = Math.min(frame.radius * scale, w / 2, h / 2);
    g.save();
    if (r > 0) { g.beginPath(); g.roundRect(x, y, w, h, r); g.clip(); }
    g.drawImage(p.source, s.x, s.y, s.w, s.h, x, y, w, h);
    g.restore();
  });
  return canvas;
}
