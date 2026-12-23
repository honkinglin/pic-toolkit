/** Laying two pictures over each other to compare them. */
export interface PicSize { width: number; height: number }

/**
 * The box both pictures are drawn into: the first one's shape, large enough to show every pixel of the
 * more detailed one. `sameShape` is false when the second has to be fitted in with empty edges.
 */
export function compareBox(a: PicSize, b: PicSize): PicSize & { sameShape: boolean } {
  // Pictures without a size of their own (some SVGs) take the other one's.
  const known = (s: PicSize) => s.width > 0 && s.height > 0;
  if (!known(a)) a = known(b) ? b : { width: 1, height: 1 };
  if (!known(b)) b = a;
  const kx = b.width / a.width, ky = b.height / a.height;
  const k = Math.max(1, Math.min(kx, ky));
  // One pixel of rounding is normal when a picture was resized.
  const fit = Math.min(kx, ky), off = Math.max(Math.abs(b.width - a.width * fit), Math.abs(b.height - a.height * fit));
  return { width: Math.round(a.width * k), height: Math.round(a.height * k), sameShape: off <= 1.5 || Math.abs(kx / ky - 1) < 0.005 };
}

/**
 * How much each pixel differs, 0–255: the largest difference of any channel. Colors count as far as they
 * are visible, so two fully transparent pixels are equal whatever color they hide.
 */
export function pixelDelta(a: ArrayLike<number>, b: ArrayLike<number>): Uint8Array {
  const out = new Uint8Array(a.length >> 2);
  for (let i = 0, p = 0; i < out.length; i++, p += 4) {
    const aa = a[p + 3]!, ba = b[p + 3]!;
    let d = Math.abs(aa - ba);
    for (let c = 0; c < 3; c++) {
      const v = Math.abs(a[p + c]! * aa - b[p + c]! * ba) / 255;
      if (v > d) d = v;
    }
    out[i] = Math.round(d);
  }
  return out;
}

/**
 * Paint the differences above `ignore` in red, stronger where they are larger, over a pale gray copy of
 * `base`. All arrays are RGBA. Returns how many pixels were marked.
 */
export function paintDelta(base: ArrayLike<number>, delta: Uint8Array, ignore: number, out: Uint8ClampedArray): number {
  let n = 0;
  for (let i = 0, p = 0; i < delta.length; i++, p += 4) {
    const lum = 0.299 * base[p]! + 0.587 * base[p + 1]! + 0.114 * base[p + 2]!;
    const g = 255 - (255 - lum) * 0.3 * (base[p + 3]! / 255);
    const d = delta[i]!;
    out[p + 3] = 255;
    if (d > ignore) {
      n++;
      const k = Math.min(1, 0.45 + d / 100);
      out[p] = g + (220 - g) * k; out[p + 1] = g * (1 - k); out[p + 2] = g + (40 - g) * k;
    } else out[p] = out[p + 1] = out[p + 2] = g;
  }
  return n;
}
