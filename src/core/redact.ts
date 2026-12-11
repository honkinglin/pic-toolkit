/**
 * Redaction: hide parts of an image with a mosaic, a blur or a solid box. Pixels inside a region are
 * replaced by block averages, so the original detail is gone from the output (not just covered).
 */
import type { Rect } from './transform';

export type RedactStyle = 'mosaic' | 'blur' | 'solid';

/** Block size in pixels for strength 1–10: 0.4–4% of the image's long side, at least 4 px. */
export function redactBlock(W: number, H: number, strength: number): number {
  return Math.max(4, Math.round(Math.max(W, H) * Math.min(10, Math.max(1, strength)) * 0.004));
}

/** Integer pixel bounds of `r` inside W×H, or null if it is empty. */
export function clipRect(r: Rect, W: number, H: number): Rect | null {
  const x0 = Math.max(0, Math.floor(Math.min(r.x, r.x + r.w))), y0 = Math.max(0, Math.floor(Math.min(r.y, r.y + r.h)));
  const x1 = Math.min(W, Math.ceil(Math.max(r.x, r.x + r.w))), y1 = Math.min(H, Math.ceil(Math.max(r.y, r.y + r.h)));
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

/**
 * Average RGBA over `block`×`block` cells of a w×h RGBA buffer (cells at the right/bottom edge are
 * smaller). Returns a cols×rows RGBA buffer, one pixel per cell.
 */
export function blockAverages(data: Uint8ClampedArray, w: number, h: number, block: number): { data: Uint8ClampedArray<ArrayBuffer>; cols: number; rows: number } {
  const cols = Math.ceil(w / block), rows = Math.ceil(h / block);
  const out = new Uint8ClampedArray(cols * rows * 4);
  for (let by = 0; by < rows; by++) {
    for (let bx = 0; bx < cols; bx++) {
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      const y1 = Math.min(h, (by + 1) * block), x1 = Math.min(w, (bx + 1) * block);
      for (let y = by * block; y < y1; y++) {
        for (let x = bx * block, i = (y * w + x) * 4; x < x1; x++, i += 4) {
          const al = data[i + 3]!;
          r += data[i]! * al; g += data[i + 1]! * al; b += data[i + 2]! * al; a += al; n++;
        }
      }
      const o = (by * cols + bx) * 4;
      if (a) { out[o] = r / a; out[o + 1] = g / a; out[o + 2] = b / a; }
      out[o + 3] = a / n;
    }
  }
  return { data: out, cols, rows };
}

/** Fill every cell of a w×h RGBA buffer with its block average (in place). */
export function mosaicPixels(data: Uint8ClampedArray, w: number, h: number, block: number): void {
  const avg = blockAverages(data, w, h, block);
  for (let y = 0; y < h; y++) {
    const row = Math.floor(y / block) * avg.cols;
    for (let x = 0; x < w; x++) {
      const o = (row + Math.floor(x / block)) * 4, i = (y * w + x) * 4;
      data[i] = avg.data[o]!; data[i + 1] = avg.data[o + 1]!; data[i + 2] = avg.data[o + 2]!; data[i + 3] = avg.data[o + 3]!;
    }
  }
}

export interface RedactOptions {
  style: RedactStyle;
  /** 1–10 for mosaic and blur. */
  strength: number;
  /** Fill for the solid style. */
  color: string;
}

/**
 * Apply the regions (in pixels of the original image) to a canvas holding that image drawn at `scale`.
 * Previews pass their scale so the result looks the same as the full-size export.
 */
export function applyRedactions(canvas: HTMLCanvasElement | OffscreenCanvas, regions: Rect[], opts: RedactOptions, scale = 1): void {
  const ctx = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!ctx) throw new Error('Canvas 2D not available');
  const W = canvas.width, H = canvas.height;
  const block = Math.max(2, Math.round(redactBlock(W / scale, H / scale, opts.strength) * scale));
  for (const raw of regions) {
    const r = clipRect({ x: raw.x * scale, y: raw.y * scale, w: raw.w * scale, h: raw.h * scale }, W, H);
    if (!r) continue;
    if (opts.style === 'solid') {
      ctx.fillStyle = opts.color;
      ctx.fillRect(r.x, r.y, r.w, r.h);
      continue;
    }
    const img = ctx.getImageData(r.x, r.y, r.w, r.h);
    if (opts.style === 'mosaic') {
      mosaicPixels(img.data, r.w, r.h, block);
      ctx.putImageData(img, r.x, r.y);
      continue;
    }
    // Blur: block averages (the detail is destroyed here), then a smooth upscale for a soft look.
    const avg = blockAverages(img.data, r.w, r.h, block);
    const small = new OffscreenCanvas(avg.cols, avg.rows);
    small.getContext('2d')!.putImageData(new ImageData(avg.data, avg.cols, avg.rows), 0, 0);
    ctx.save();
    ctx.beginPath();
    ctx.rect(r.x, r.y, r.w, r.h);
    ctx.clip();
    ctx.clearRect(r.x, r.y, r.w, r.h); // so no original pixel shows through semi-transparent cells
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    // Scaling each average up to its cell puts the pixel centre on the cell centre; bilinear filtering blends between.
    ctx.drawImage(small, r.x, r.y, avg.cols * block, avg.rows * block);
    ctx.restore();
  }
}
