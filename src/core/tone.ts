/**
 * Color adjustments and filters, straight on the pixels: the same code draws the preview and, in the worker,
 * the full-size picture. (Safari has no canvas filters.) No DOM.
 */

/** Every value −100…100, except `fade` and `vignette` 0…100. All 0: nothing changes. */
export interface Tone {
  brightness: number; contrast: number; highlights: number; shadows: number;
  saturation: number; warmth: number; tint: number; fade: number; vignette: number;
}
export const NEUTRAL: Tone = { brightness: 0, contrast: 0, highlights: 0, shadows: 0, saturation: 0, warmth: 0, tint: 0, fade: 0, vignette: 0 };
export const TONE_KEYS = Object.keys(NEUTRAL) as (keyof Tone)[];
export const toneMin = (k: keyof Tone) => (k === 'fade' || k === 'vignette' ? 0 : -100);

type RGB = [number, number, number];
/** `dark` / `light`: color added to the shadows and to the highlights. */
interface Look extends Partial<Tone> { dark?: RGB; light?: RGB }

export const FILTERS = {
  none: {},
  vivid: { contrast: 18, saturation: 32, shadows: 8 },
  fresh: { brightness: 16, contrast: -8, saturation: 8, warmth: -10, shadows: 18, fade: 8 },
  warm: { brightness: 6, warmth: 30, saturation: 8, light: [0.02, 0.01, -0.02] },
  cool: { warmth: -30, contrast: 8, saturation: -6, dark: [-0.01, 0, 0.03] },
  food: { brightness: 12, contrast: 12, saturation: 26, warmth: 14, shadows: 12 },
  film: { contrast: 12, saturation: -14, fade: 26, highlights: -18, dark: [-0.01, 0.02, 0.02], light: [0.03, 0.01, -0.03] },
  cinema: { contrast: 22, saturation: -6, dark: [-0.05, 0.02, 0.07], light: [0.06, 0.01, -0.07], vignette: 14 },
  vintage: { saturation: -30, warmth: 22, fade: 42, contrast: 6, dark: [0.04, 0, 0.03], light: [0.02, 0.01, -0.06], vignette: 22 },
  sepia: { saturation: -100, contrast: 6, fade: 12, dark: [0.05, 0.01, -0.03], light: [0.06, 0, -0.14] },
  mono: { saturation: -100, contrast: 10 },
  noir: { saturation: -100, contrast: 58, shadows: -18, vignette: 24 },
} satisfies Record<string, Look>;
export type FilterId = keyof typeof FILTERS;
export const FILTER_IDS = Object.keys(FILTERS) as FilterId[];

/** What to do to a picture: first its levels (`auto`), then the filter, then the adjustments. */
export interface ToneSpec { filter: FilterId; /** Of the filter, 0–100. */ strength: number; auto: boolean; tone: Tone }

export const isNeutral = (s: ToneSpec) => !s.auto && (s.filter === 'none' || s.strength === 0) && TONE_KEYS.every((k) => s.tone[k] === 0);

const clamp = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** One color channel (0 red, 1 green, 2 blue), 0–1 in and out. Never turns lighter into darker. */
function curve(l: Look, ch: 0 | 1 | 2, x: number): number {
  const at = (k: keyof Tone) => (l[k] ?? 0) / 100;
  // White balance as a gain, so that it can also correct a white that isn't.
  const w = at('warmth'), t = at('tint');
  x = clamp(x * (ch === 0 ? 1 + 0.2 * w + 0.06 * t : ch === 1 ? 1 - 0.14 * t : 1 - 0.26 * w + 0.06 * t));
  x **= 2 ** -at('brightness'); // black and white stay
  const sh = at('shadows'), hi = at('highlights');
  x += (sh > 0 ? 1.6 : 0.9) * sh * x * (1 - x) ** 2;
  x += (hi > 0 ? 0.9 : 1.6) * hi * x * x * (1 - x);
  const c = at('contrast');
  x = c > 0 ? x + 0.9 * c * (x * x * (3 - 2 * x) - x) : 0.5 + (x - 0.5) * (1 + 0.6 * c);
  const f = at('fade');
  return clamp(x * (1 - 0.24 * f) + 0.18 * f);
}

/** The filter's own colors. After the saturation, so that a picture without color can be tinted. */
const stain = (l: Look, ch: 0 | 1 | 2, x: number) => x + (l.dark?.[ch] ?? 0) * (1 - x) ** 2 + (l.light?.[ch] ?? 0) * x * x;

/** Levels that stretch a dull picture: brightness `lo` becomes black, `hi` white, the middle moves towards `gamma`. */
export interface Levels { lo: number; hi: number; gamma: number }

/** Found from about 100,000 pixels spread over the picture, so a small copy gives nearly the same answer. */
export function autoLevels(d: ArrayLike<number>): Levels {
  const hist = new Uint32Array(256), step = Math.max(1, Math.floor(d.length / 4 / 100_003)) * 4;
  let n = 0;
  for (let i = 0; i < d.length; i += step) if (d[i + 3]! > 127) { hist[(d[i]! * 54 + d[i + 1]! * 183 + d[i + 2]! * 19) >> 8]!++; n++; }
  if (!n) return { lo: 0, hi: 1, gamma: 1 };
  const at = (share: number) => { let s = 0; for (let v = 0; v < 256; v++) if ((s += hist[v]!) > share * n) return v / 255; return 1; };
  // Limited, so that fog stays fog and a night stays a night.
  const lo = Math.min(at(0.004), 0.22), hi = Math.max(at(0.996), 0.7), mid = (at(0.5) - lo) / (hi - lo);
  const gamma = mid > 0.02 && mid < 0.98 ? Math.log(0.46) / Math.log(mid) : 1;
  return { lo, hi, gamma: 1 + (Math.min(1.5, Math.max(0.6, gamma)) - 1) * 0.6 };
}

const STEPS = 1023;
/** Per channel, 0–1 → 0–STEPS, so the next table can be looked up directly. */
const table = (f: (ch: 0 | 1 | 2, x: number) => number) => ([0, 1, 2] as const).map((ch) => Float32Array.from({ length: STEPS + 1 }, (_, i) => clamp(f(ch, i / STEPS)) * STEPS)) as [Float32Array, Float32Array, Float32Array];

/** Applies `spec` in place. `levels`: for `auto`, where they are already known. */
export function applyTone(img: { data: Uint8ClampedArray; width: number; height: number }, spec: ToneSpec, levels?: Levels): void {
  if (isNeutral(spec)) return;
  const { data: d, width, height } = img, look: Look = FILTERS[spec.filter], k = spec.filter === 'none' ? 0 : spec.strength / 100, tone = spec.tone;
  const a = spec.auto ? (levels ?? autoLevels(d)) : { lo: 0, hi: 1, gamma: 1 };
  const level = (x: number) => clamp((x - a.lo) / (a.hi - a.lo)) ** a.gamma;
  // First table from the 256 values of the picture, second from the 1024 steps of the filter's result.
  const [r0, g0, b0] = ([0, 1, 2] as const).map(() => Float32Array.from({ length: 256 }, (_, i) => level(i / 255) * STEPS)) as [Float32Array, Float32Array, Float32Array];
  const [r1, g1, b1] = table((ch, x) => curve(look, ch, x)), [r2, g2, b2] = table((ch, x) => curve(tone, ch, x));
  const tinted = !!(look.dark || look.light), [rt, gt, bt] = table((ch, x) => stain(look, ch, x));
  const s1 = (look.saturation ?? 0) / 100, s2 = tone.saturation / 100;
  const vig = Math.min(1, ((look.vignette ?? 0) * k + tone.vignette) / 100) * 0.75;
  const cx = (width - 1) / 2, cy = (height - 1) / 2, far = cx * cx + cy * cy || 1;
  for (let y = 0, i = 0; y < height; y++) {
    const dy = (y - cy) ** 2;
    for (let x = 0; x < width; x++, i += 4) {
      if (!d[i + 3]) continue;
      let r = r0[d[i]!]!, g = g0[d[i + 1]!]!, b = b0[d[i + 2]!]!;
      if (k) {
        let R = r1[(r + 0.5) | 0]!, G = g1[(g + 0.5) | 0]!, B = b1[(b + 0.5) | 0]!;
        if (s1) { const l = R * 0.2126 + G * 0.7152 + B * 0.0722, m = gain(s1, R, G, B); R = l + (R - l) * m; G = l + (G - l) * m; B = l + (B - l) * m; }
        if (tinted) { R = rt[(cut(R) + 0.5) | 0]!; G = gt[(cut(G) + 0.5) | 0]!; B = bt[(cut(B) + 0.5) | 0]!; }
        r = cut(r + (R - r) * k); g = cut(g + (G - g) * k); b = cut(b + (B - b) * k);
      }
      r = r2[(r + 0.5) | 0]!; g = g2[(g + 0.5) | 0]!; b = b2[(b + 0.5) | 0]!;
      if (s2) { const l = r * 0.2126 + g * 0.7152 + b * 0.0722, m = gain(s2, r, g, b); r = l + (r - l) * m; g = l + (g - l) * m; b = l + (b - l) * m; }
      let f = 255 / STEPS;
      if (vig) { const t = Math.max(0, ((x - cx) ** 2 + dy) / far - 0.12) / 0.88; f *= 1 - vig * t * t * (3 - 2 * t); }
      d[i] = r * f; d[i + 1] = g * f; d[i + 2] = b * f; // rounded and cut to 0–255 by the array
    }
  }
}

const cut = (v: number) => (v < 0 ? 0 : v > STEPS ? STEPS : v);
/** Strong colors get less of an increase, so that they keep their detail. */
function gain(s: number, r: number, g: number, b: number): number {
  return s <= 0 ? 1 + s : 1 + s * (1.2 - 0.9 * ((Math.max(r, g, b) - Math.min(r, g, b)) / STEPS));
}
