/**
 * "Make it smaller than N bytes": pick the highest quality that fits at full size. Only when even the
 * lowest acceptable quality is too big, scale down — to the size where a decent quality (floorQuality)
 * just fits, so we neither keep a blocky full-size image nor shrink more than needed. Pure: the
 * encoder is injected.
 */
export interface FitOptions {
  /** Lossy formats search quality; lossless (PNG) can only shrink dimensions. */
  lossy: boolean;
  /** Integer percent. The lowest quality tried at full size. */
  minQuality?: number;
  maxQuality?: number;
  /** Quality aimed for once we have to scale down. */
  floorQuality?: number;
  /** Smallest allowed scale factor before giving up. */
  minScale?: number;
}
export interface FitResult<T> { data: T; quality: number; scale: number; fits: boolean; tries: number }

export async function fitToSize<T extends { byteLength: number }>(
  encode: (quality: number, scale: number) => Promise<T>,
  maxBytes: number,
  { lossy, minQuality = 30, maxQuality = 92, floorQuality = 60, minScale = 0.05 }: FitOptions,
): Promise<FitResult<T>> {
  let tries = 0;
  const enc = (q: number, s: number) => { tries++; return encode(q / 100, s); };
  const fits = (r: T) => r.byteLength <= maxBytes;
  /** Bytes grow roughly with pixel count: the scale that would bring `bytes` to the budget, with margin. */
  const rescale = (s: number, bytes: number) => Math.min(1, s * Math.sqrt(maxBytes / bytes) * 0.96);

  /** Highest quality in [lo, hi] at scale s, given that `atLo` (quality lo) fits. */
  const search = async (s: number, lo: number, hi: number, atLo: T) => {
    let best = atLo;
    while (hi - lo > 1) {
      const mid = Math.round((lo + hi) / 2);
      const r = await enc(mid, s);
      if (fits(r)) { lo = mid; best = r; } else hi = mid;
    }
    return { data: best, quality: lo, scale: s, fits: true, tries };
  };

  if (!lossy) {
    let s = 1, r = await enc(100, s);
    for (let i = 0; i < 8 && !fits(r); i++) {
      const next = Math.min(s * 0.98, rescale(s, r.byteLength));
      if (next < minScale) break;
      s = next;
      r = await enc(100, s);
    }
    return { data: r, quality: 100, scale: s, fits: fits(r), tries };
  }

  const top = await enc(maxQuality, 1);
  if (fits(top)) return { data: top, quality: maxQuality, scale: 1, fits: true, tries };
  const low = await enc(minQuality, 1);
  if (fits(low)) return search(1, minQuality, maxQuality, low);

  // Too big even at minQuality: find the largest scale where floorQuality fits. Secant steps first,
  // then bisection between the largest scale that fitted and the smallest that didn't.
  const floor = Math.max(minQuality, floorQuality);
  let s = rescale(1, low.byteLength);
  let best: { r: T; s: number } | undefined;
  let tooBig = 1; // smallest scale known not to fit at floorQuality
  let last = low;
  for (let i = 0; i < 7 && s >= minScale; i++) {
    const r = await enc(floor, s);
    last = r;
    if (fits(r)) {
      best = { r, s };
      if (r.byteLength > maxBytes * 0.85) break; // close enough to the budget
    } else {
      tooBig = Math.min(tooBig, s);
    }
    if (best && tooBig / best.s < 1.06) break;
    const guess = fits(r) ? rescale(s, r.byteLength) : Math.min(s * 0.98, rescale(s, r.byteLength));
    const lo = best?.s ?? 0;
    // Keep the next try strictly between the bounds; bisect when the secant guess falls outside.
    s = guess > lo && guess < tooBig ? guess : best ? Math.sqrt(lo * tooBig) : guess;
  }
  if (!best) return { data: last, quality: floor, scale: s, fits: false, tries };
  return search(best.s, floor, maxQuality, best.r);
}

/** Output size from an optional width and height; one alone keeps the shape. */
export function targetSize(w: number, h: number, tw?: number, th?: number): [number, number] {
  if (tw && !th) return [tw, Math.max(1, Math.round((h * tw) / w))];
  if (th && !tw) return [Math.max(1, Math.round((w * th) / h)), th];
  return [tw || w, th || h];
}
