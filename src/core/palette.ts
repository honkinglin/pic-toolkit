/** Colours: conversions for display, and a dominant-colour palette from an image (median cut). */

export type RGB = [number, number, number];
export type ColorFormat = 'hex' | 'rgb' | 'hsl';

const hex2 = (n: number) => Math.round(n).toString(16).padStart(2, '0');
export const rgbToHex = ([r, g, b]: RGB) => `#${hex2(r)}${hex2(g)}${hex2(b)}`.toUpperCase();

/** HSL with h in degrees, s and l in percent (rounded). */
export function rgbToHsl([r, g, b]: RGB): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  let h = 0, s = 0;
  if (d) {
    s = d / (1 - Math.abs(2 * l - 1));
    h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
  }
  return [Math.round(h), Math.round(s * 100), Math.round(l * 100)];
}

export function formatColor(c: RGB, f: ColorFormat): string {
  if (f === 'hex') return rgbToHex(c);
  if (f === 'rgb') return `rgb(${c.map(Math.round).join(', ')})`;
  const [h, s, l] = rgbToHsl(c);
  return `hsl(${h}, ${s}%, ${l}%)`;
}

/** WCAG relative luminance (0–1). */
export function luminance([r, g, b]: RGB): number {
  const lin = (v: number) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** Black or white, whichever reads better on `c`. */
export const textOn = (c: RGB): '#000000' | '#ffffff' => (luminance(c) > 0.179 ? '#000000' : '#ffffff');

export interface Swatch { rgb: RGB; /** Share of the image's (opaque) pixels, 0–1. */ share: number }

/**
 * The `count` dominant colours of an RGBA image, most common first. A median-cut variant: the box of colours
 * with the largest squared error is split along its widest channel, where its two halves separate best, until there are `count`
 * boxes; each box gives its most common exact colour if that is most of it, else its average.
 * Transparent pixels (alpha < 128) are ignored.
 * Pass a downscaled image (a few hundred pixels across): the result is the same and much faster.
 */
export function extractPalette(rgba: ArrayLike<number>, count: number): Swatch[] {
  const px: number[] = [];
  for (let i = 0; i < rgba.length; i += 4) if (rgba[i + 3]! >= 128) px.push((rgba[i]! << 16) | (rgba[i + 1]! << 8) | rgba[i + 2]!);
  if (!px.length) return [];
  const ch = (p: number, c: number) => (p >> (16 - 8 * c)) & 255;
  type BoxT = { px: number[]; score: number; axis: number };
  // A box's score is its squared error (variance × pixels) over the three channels; it is split along
  // the channel with the most variance.
  const make = (list: number[]): BoxT => {
    const n = list.length, var3 = [0, 1, 2].map((c) => {
      let s = 0, s2 = 0;
      for (const p of list) { const v = ch(p, c); s += v; s2 += v * v; }
      return s2 - (s * s) / n;
    });
    return { px: list, axis: var3.indexOf(Math.max(...var3)), score: var3[0]! + var3[1]! + var3[2]! };
  };
  const boxes = [make(px)];
  while (boxes.length < count) {
    boxes.sort((a, b) => b.score - a.score);
    const box = boxes[0]!;
    if (box.score < 1 || box.px.length < 2) break; // every box is (nearly) a single colour
    const sorted = box.px.sort((a, b) => ch(a, box.axis) - ch(b, box.axis));
    // Cut where the two halves are best separated (largest between-group variance), not at the median:
    // a median cut splits big clusters in two and blends small ones together.
    const n = sorted.length;
    let total = 0;
    for (const p of sorted) total += ch(p, box.axis);
    let left = 0, best = -1, cut = n >> 1;
    for (let i = 1; i < n; i++) {
      left += ch(sorted[i - 1]!, box.axis);
      if (ch(sorted[i]!, box.axis) === ch(sorted[i - 1]!, box.axis)) continue; // only cut between values
      const m1 = left / i, m2 = (total - left) / (n - i), between = i * (n - i) * (m1 - m2) ** 2;
      if (between > best) { best = between; cut = i; }
    }
    boxes.splice(0, 1, make(sorted.slice(0, cut)), make(sorted.slice(cut)));
  }
  return boxes
    .map((b) => {
      const n = b.px.length, freq = new Map<number, number>();
      let r = 0, g = 0, bl = 0, top = 0, topN = 0;
      for (const p of b.px) {
        r += ch(p, 0); g += ch(p, 1); bl += ch(p, 2);
        const f = (freq.get(p) ?? 0) + 1;
        freq.set(p, f);
        if (f > topN) { topN = f; top = p; }
      }
      // Flat graphics (logos, UI): one exact colour fills most of the box; report it, not an average
      // pulled off by anti-aliased edges. Photos have no such colour and get the average.
      const rgb: RGB = topN * 2 > n ? [ch(top, 0), ch(top, 1), ch(top, 2)] : [Math.round(r / n), Math.round(g / n), Math.round(bl / n)];
      return { rgb, share: n / px.length };
    })
    .sort((a, b) => b.share - a.share);
}

/** The palette as CSS custom properties. */
export const paletteCss = (sw: Swatch[], prefix = 'color') =>
  `:root {\n${sw.map((s, i) => `  --${prefix}-${i + 1}: ${rgbToHex(s.rgb)};`).join('\n')}\n}`;
