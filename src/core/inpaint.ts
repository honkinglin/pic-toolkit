/**
 * Object eraser: fill a painted area with plausible background (MI-GAN, Picsart AI Research, MIT).
 * The model ("pipeline v2" ONNX export) takes uint8 RGB [1,3,H,W] and a uint8 mask [1,1,H,W] where
 * 0 = fill and 255 = keep, crops around the hole itself, and returns the whole image with the hole filled.
 * Only the area around the strokes is sent to it, so huge photos stay cheap.
 */

export interface Box { x: number; y: number; w: number; h: number }

/** Mask pixels at or above this alpha count as painted. */
export const MASK_ON = 64;

/** Bounding box of the painted pixels of an RGBA mask (alpha channel), or null when nothing is painted. */
export function maskBounds(rgba: ArrayLike<number>, w: number, h: number): Box | null {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (rgba[(y * w + x) * 4 + 3]! < MASK_ON) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/**
 * The area to hand the model: the hole plus surrounding context (as much again on each side, at least
 * 48 px), kept inside the image. Integer pixels.
 */
export function contextBox(hole: Box, w: number, h: number): Box {
  const m = Math.max(48, Math.max(hole.w, hole.h));
  const x0 = Math.max(0, Math.floor(hole.x - m)), y0 = Math.max(0, Math.floor(hole.y - m));
  const x1 = Math.min(w, Math.ceil(hole.x + hole.w + m)), y1 = Math.min(h, Math.ceil(hole.y + hole.h + m));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Map a box from preview pixels to image pixels (scale = preview / image). */
export function scaleBox(b: Box, scale: number, w: number, h: number): Box {
  const x0 = Math.max(0, Math.floor(b.x / scale)), y0 = Math.max(0, Math.floor(b.y / scale));
  const x1 = Math.min(w, Math.ceil((b.x + b.w) / scale)), y1 = Math.min(h, Math.ceil((b.y + b.h) / scale));
  return { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) };
}

/** RGBA → planar uint8 RGB (the model's image input). */
export function planarRgb(rgba: ArrayLike<number>, w: number, h: number): Uint8Array {
  const n = w * h, out = new Uint8Array(3 * n);
  for (let i = 0; i < n; i++) {
    out[i] = rgba[i * 4]!;
    out[n + i] = rgba[i * 4 + 1]!;
    out[2 * n + i] = rgba[i * 4 + 2]!;
  }
  return out;
}

/**
 * RGBA mask (painted = alpha ≥ MASK_ON) → the model's mask: 0 = fill, 255 = keep. The hole is grown by
 * `grow` pixels (square), so the soft edge of an object is replaced too, not left as a halo.
 */
export function holeMask(rgba: ArrayLike<number>, w: number, h: number, grow = 0): Uint8Array {
  const n = w * h;
  const on = new Uint8Array(n);
  for (let i = 0; i < n; i++) on[i] = rgba[i * 4 + 3]! >= MASK_ON ? 1 : 0;
  // Square dilation, separable: a pixel is on when an on pixel lies within `grow` along the row, then the column.
  const rows = grow > 0 ? dilate1d(on, w, h, 1, w, grow) : on;
  const hole = grow > 0 ? dilate1d(rows, h, w, w, 1, grow) : rows;
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) out[i] = hole[i] ? 0 : 255;
  return out;
}

/** 1-D dilation of `src` along lines of `len` pixels (`step` apart), `count` lines (`stride` apart). */
function dilate1d(src: Uint8Array, len: number, count: number, step: number, stride: number, r: number): Uint8Array {
  const out = new Uint8Array(src.length);
  for (let l = 0; l < count; l++) {
    const o = l * stride;
    let d = Infinity; // distance to the nearest on pixel seen so far (forward, then backward)
    for (let i = 0; i < len; i++) { d = src[o + i * step] ? 0 : d + 1; if (d <= r) out[o + i * step] = 1; }
    d = Infinity;
    for (let i = len - 1; i >= 0; i--) { d = src[o + i * step] ? 0 : d + 1; if (d <= r) out[o + i * step] = 1; }
  }
  return out;
}

/**
 * Write the model's planar RGB result into `rgba` where the hole is (mask 0); pixels outside stay
 * untouched. Filled pixels become opaque.
 */
export function pasteFill(rgba: Uint8ClampedArray, result: ArrayLike<number>, mask: ArrayLike<number>, w: number, h: number): void {
  const n = w * h;
  for (let i = 0; i < n; i++) {
    if (mask[i]) continue;
    rgba[i * 4] = result[i]!;
    rgba[i * 4 + 1] = result[n + i]!;
    rgba[i * 4 + 2] = result[2 * n + i]!;
    rgba[i * 4 + 3] = 255;
  }
}
