/**
 * Cleaner edges for cut-outs. A half-transparent edge pixel (hair, soft outlines) is a mix of the subject and
 * the old background, `pixel = a·subject + (1 − a)·background`, so on a new background it keeps a rim of the
 * old one. This works out the subject's own color for those pixels and keeps only that.
 *
 * Colors: blur fusion (Forte, "Approximate Fast Foreground Colour Estimation", ICIP 2021). Box blurs weighted
 * by how pure a pixel is give the average subject and background around each pixel, first in a wide window, then in a
 * narrow one; what they don't explain of the pixel is added back as detail.
 *
 * Alpha: the models draw hair as a soft haze. Where subject and background clearly differ, the pixel's place
 * between the two colors says how much of it is subject, which brings single strands back.
 */

/** Box average of `src` (w×h) with radius `r`, edges repeated by shrinking the window. */
function boxBlur(src: Float32Array, w: number, h: number, r: number, out: Float32Array, tmp: Float32Array): Float32Array {
  for (let y = 0; y < h; y++) {
    const o = y * w;
    let s = 0, n = 0;
    for (let x = 0; x < Math.min(r, w); x++) { s += src[o + x]!; n++; }
    for (let x = 0; x < w; x++) {
      if (x + r < w) { s += src[o + x + r]!; n++; }
      if (x - r - 1 >= 0) { s -= src[o + x - r - 1]!; n--; }
      tmp[o + x] = s / n;
    }
  }
  // Whole rows at a time: columns one by one would miss the CPU cache on large pictures.
  const sum = new Float64Array(w);
  let n = 0;
  const add = (y: number, k: number) => { const o = y * w; for (let x = 0; x < w; x++) sum[x]! += k * tmp[o + x]!; n += k; };
  for (let y = 0; y < Math.min(r, h); y++) add(y, 1);
  for (let y = 0; y < h; y++) {
    if (y + r < h) add(y + r, 1);
    if (y - r - 1 >= 0) add(y - r - 1, -1);
    const o = y * w;
    for (let x = 0; x < w; x++) out[o + x] = sum[x]! / n;
  }
  return out;
}

const EPS = 1e-6;
/** Narrow window, in pixels; the wide one is a share of the longest side. */
const NARROW = 6, WIDE_SHARE = 1 / 24;
/** Color distance between subject and background at which the pixel's color counts as much as the model's alpha. */
const CLEAR = 120;
const byte = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);

/**
 * Clean the partly transparent pixels of `rgba` (straight alpha, w×h, changed in place). The colors of
 * transparent pixels must still be the photo's: they show the background. Solid and empty pixels stay as they are.
 * Works in strips of `rows` rows to keep memory low; the result doesn't depend on it.
 */
export function cleanEdges(rgba: Uint8ClampedArray, w: number, h: number, rows = 512): void {
  const wide = Math.max(8, Math.round(Math.max(w, h) * WIDE_SHARE));
  const margin = wide + NARROW;
  const src = rgba.slice(); // strips overlap, and each needs the original pixels
  for (let y = 0; y < h; y += rows) {
    const from = Math.max(0, y - margin), to = Math.min(h, y + rows + margin);
    cleanStrip(src.subarray(from * w * 4, to * w * 4), rgba, w, to - from, wide, from, y, Math.min(h, y + rows));
  }
}

/** Clean rows `y0`–`y1` of `out`; `src` is the original from row `from`, `h` rows. */
function cleanStrip(src: Uint8ClampedArray, out: Uint8ClampedArray, w: number, h: number, wide: number, from: number, y0: number, y1: number) {
  const n = w * h, first = (y0 - from) * w, last = (y1 - from) * w;
  let soft = false;
  for (let i = first; i < last && !soft; i++) { const v = src[i * 4 + 3]!; soft = v > 0 && v < 255; }
  if (!soft) return;

  const a = new Float32Array(n), t = new Float32Array(n), tmp = new Float32Array(n);
  // How much each pixel tells about the subject and about the background: nearly pure ones count most.
  const wf = new Float32Array(n), wb = new Float32Array(n);
  for (let i = 0; i < n; i++) { a[i] = src[i * 4 + 3]! / 255; wf[i] = a[i]! ** 3; wb[i] = (1 - a[i]!) ** 3; }
  const sum = (x: Float32Array, r: number) => boxBlur(x, w, h, r, new Float32Array(n), tmp);
  const fWide = sum(wf, wide), fNarrow = sum(wf, NARROW), bWide = sum(wb, wide), bNarrow = sum(wb, NARROW);
  // Subject and background colors around each pixel, per channel.
  const F: Float32Array[] = [], B: Float32Array[] = [];
  for (let c = 0; c < 3; c++) {
    const f = new Float32Array(n), b = new Float32Array(n);
    for (let i = 0; i < n; i++) { const v = src[i * 4 + c]!; t[i] = v * wf[i]!; b[i] = v * wb[i]!; }
    boxBlur(t, w, h, wide, f, tmp);
    boxBlur(b, w, h, wide, b, tmp);
    for (let i = 0; i < n; i++) {
      const al = a[i]!, fi = f[i]! / (fWide[i]! + EPS), bi = b[i]! / (bWide[i]! + EPS);
      f[i] = byte(fi + al * (src[i * 4 + c]! - al * fi - (1 - al) * bi)) * wf[i]!;
      b[i] = bi * wb[i]!;
    }
    boxBlur(f, w, h, NARROW, f, tmp);
    boxBlur(b, w, h, NARROW, b, tmp);
    for (let i = 0; i < n; i++) { f[i]! /= fNarrow[i]! + EPS; b[i]! /= bNarrow[i]! + EPS; }
    F.push(f); B.push(b);
  }

  for (let i = first; i < last; i++) {
    let al = a[i]!;
    if (al <= 0 || al >= 1) continue;
    const o = i * 4, to = o + from * w * 4;
    let dot = 0, d2 = 0;
    for (let c = 0; c < 3; c++) { const b = B[c]![i]!, d = F[c]![i]! - b; dot += (src[o + c]! - b) * d; d2 += d * d; }
    const seen = Math.min(1, Math.max(0, dot / (d2 + EPS)));
    // Trust the model where it is nearly sure (no holes in clothes the color of the wall) and where the colors are close.
    const sure = Math.max(al, 1 - al) ** 4;
    al += (1 - sure) * (d2 / (d2 + CLEAR * CLEAR)) * (seen - al);
    for (let c = 0; c < 3; c++) { const f = F[c]![i]!; out[to + c] = f + al * (src[o + c]! - al * f - (1 - al) * B[c]![i]!); }
    out[to + 3] = al * 255;
  }
}
