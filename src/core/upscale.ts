/**
 * AI upscaling (Swin2SR) helpers that don't need the model: tile planning, tensor packing, size limits.
 * The model sees the image in tiles; each tile is read with a margin of real neighbouring pixels and only
 * its middle is kept, so tile edges never show as seams.
 */

export type UpscaleFactor = 2 | 4;

/** Largest output the tool makes: browsers fail on bigger canvases (and the PNG would be huge). */
export const UPSCALE_MAX_OUT = 16_777_216;
/** Longest output side (Chrome/Safari canvas limit). */
export const UPSCALE_MAX_SIDE = 16_384;

/** Factor to shrink the input by first (≤ 1) so the upscaled result stays within the limits. */
export function upscaleInputScale(w: number, h: number, factor: UpscaleFactor): number {
  if (w <= 0 || h <= 0) return 1;
  return Math.min(1, UPSCALE_MAX_SIDE / (Math.max(w, h) * factor), Math.sqrt(UPSCALE_MAX_OUT / (w * h * factor * factor)));
}

/** Swin2SR works on 8×8 windows: inputs are padded up to a multiple of this. */
export const SR_WINDOW = 8;

export interface Tile {
  /** The part of the output this tile owns, in input pixels. */
  x: number; y: number; w: number; h: number;
  /** What the model reads: the owned part plus at least `pad` pixels around it (clamped to the image), starting
   * on the 8-pixel window grid. */
  rx: number; ry: number; rw: number; rh: number;
}

/**
 * Cover a w×h image with tiles owning at most `size`×`size` pixels each, read with a `pad` margin.
 * Tiles are spread evenly (no thin strip at the end).
 */
export function planTiles(w: number, h: number, size: number, pad: number): Tile[] {
  const cuts = (n: number) => {
    const k = Math.max(1, Math.ceil(n / size));
    return Array.from({ length: k + 1 }, (_, i) => Math.round((i * n) / k));
  };
  const xs = cuts(w), ys = cuts(h), tiles: Tile[] = [];
  for (let j = 0; j + 1 < ys.length; j++) for (let i = 0; i + 1 < xs.length; i++) {
    const x = xs[i]!, y = ys[j]!, x2 = xs[i + 1]!, y2 = ys[j + 1]!;
    // Read origins on the model's 8-pixel window grid, so every tile sees the windows the whole image would.
    const rx = Math.max(0, Math.floor((x - pad) / SR_WINDOW) * SR_WINDOW), ry = Math.max(0, Math.floor((y - pad) / SR_WINDOW) * SR_WINDOW);
    tiles.push({ x, y, w: x2 - x, h: y2 - y, rx, ry, rw: Math.min(w, x2 + pad) - rx, rh: Math.min(h, y2 + pad) - ry });
  }
  return tiles;
}

const up8 = (n: number) => Math.ceil(n / SR_WINDOW) * SR_WINDOW;

/**
 * The tile's read area from an RGBA image (width `iw`) as a planar float RGB tensor in 0–1, padded to a
 * multiple of 8 by repeating the last row/column. Returns the data and its padded size.
 */
export function tileTensor(rgba: ArrayLike<number>, iw: number, t: Tile): { data: Float32Array; w: number; h: number } {
  const w = up8(t.rw), h = up8(t.rh), plane = w * h, data = new Float32Array(3 * plane);
  for (let y = 0; y < h; y++) {
    const sy = t.ry + Math.min(y, t.rh - 1);
    for (let x = 0; x < w; x++) {
      const s = (sy * iw + t.rx + Math.min(x, t.rw - 1)) * 4, d = y * w + x;
      data[d] = rgba[s]! / 255; data[plane + d] = rgba[s + 1]! / 255; data[2 * plane + d] = rgba[s + 2]! / 255;
    }
  }
  return { data, w, h };
}

/**
 * Write the part of a model output the tile owns into the result RGBA (width `ow` = input width × f).
 * `out` is planar RGB (0–1) of width `tw` (the padded tile width × f). Alpha is left alone.
 */
export function pasteTile(out: ArrayLike<number>, tw: number, th: number, t: Tile, f: number, dst: Uint8ClampedArray, ow: number) {
  const plane = tw * th, ox = (t.x - t.rx) * f, oy = (t.y - t.ry) * f;
  for (let y = 0; y < t.h * f; y++) {
    const srow = (oy + y) * tw + ox, drow = ((t.y * f + y) * ow + t.x * f) * 4;
    for (let x = 0; x < t.w * f; x++) {
      const s = srow + x, d = drow + x * 4;
      dst[d] = out[s]! * 255; dst[d + 1] = out[plane + s]! * 255; dst[d + 2] = out[2 * plane + s]! * 255; // clamped and rounded by the array
    }
  }
}

/**
 * Give fully transparent pixels the colour of their nearest visible neighbours (alpha stays 0), in place.
 * Transparent pixels are usually black: the model would blend that black into the edges as a dark fringe.
 * Grows the colours outward `passes` pixels (as far as the model looks); the rest gets the average colour.
 */
export function bleedTransparent(rgba: Uint8ClampedArray, w: number, h: number, passes = 24) {
  const n = w * h, known = new Uint8Array(n);
  let frontier: number[] = [], sr = 0, sg = 0, sb = 0, cnt = 0;
  for (let i = 0; i < n; i++) if (rgba[i * 4 + 3]! > 0) { known[i] = 1; sr += rgba[i * 4]!; sg += rgba[i * 4 + 1]!; sb += rgba[i * 4 + 2]!; cnt++; }
  if (cnt === n || cnt === 0) return;
  const near = (i: number) => {
    const x = i % w, out: number[] = [];
    if (x > 0) out.push(i - 1); if (x < w - 1) out.push(i + 1); if (i >= w) out.push(i - w); if (i + w < n) out.push(i + w);
    return out;
  };
  for (let i = 0; i < n; i++) if (!known[i] && near(i).some((j) => known[j])) frontier.push(i);
  for (let p = 0; p < passes && frontier.length; p++) {
    const fill: [number, number, number, number][] = [];
    for (const i of frontier) {
      let r = 0, g = 0, b = 0, k = 0;
      for (const j of near(i)) if (known[j]) { r += rgba[j * 4]!; g += rgba[j * 4 + 1]!; b += rgba[j * 4 + 2]!; k++; }
      fill.push([i, r / k, g / k, b / k]);
    }
    for (const [i, r, g, b] of fill) { rgba[i * 4] = r; rgba[i * 4 + 1] = g; rgba[i * 4 + 2] = b; known[i] = 1; }
    const next = new Set<number>();
    for (const [i] of fill) for (const j of near(i)) if (!known[j]) next.add(j);
    frontier = [...next];
  }
  for (let i = 0; i < n; i++) if (!known[i]) { rgba[i * 4] = sr / cnt; rgba[i * 4 + 1] = sg / cnt; rgba[i * 4 + 2] = sb / cnt; }
}
