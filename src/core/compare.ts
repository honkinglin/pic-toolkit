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
