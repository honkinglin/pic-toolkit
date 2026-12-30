/**
 * Screenshot beautifier: put a screenshot on a background, in an optional window frame, with rounded
 * corners and a shadow, at a chosen aspect ratio. Sizes scale with the screenshot ("units" of 1/1000 of
 * the window's longer side), so a phone capture and a 4K capture come out looking the same.
 */
import { limitScale } from './merge';
import type { Rect } from './transform';

export type BeautifyFrame = 'none' | 'macos' | 'browser';
export type BeautifyShadow = 'none' | 'soft' | 'strong';
export type BeautifyAspect = 'auto' | '1:1' | '4:3' | '16:9' | '9:16' | '4:5';

export interface BeautifyBackground {
  kind: 'gradient' | 'solid' | 'none';
  /** Gradient: two colours, top-left to bottom-right. Solid: the first. */
  colors: [string, string];
}

export interface BeautifyOptions {
  background: BeautifyBackground;
  /** Space around the window, % of its longer side (0–25). */
  padding: number;
  /** Corner radius in units (0–60). */
  radius: number;
  shadow: BeautifyShadow;
  frame: BeautifyFrame;
  dark: boolean;
  aspect: BeautifyAspect;
}

export const BEAUTIFY_DEFAULTS: BeautifyOptions = {
  background: { kind: 'gradient', colors: ['#a78bfa', '#60a5fa'] },
  padding: 8,
  radius: 14,
  shadow: 'soft',
  frame: 'macos',
  dark: false,
  aspect: 'auto',
};

/** Gradient presets: soft, readable behind most UIs. */
export const BEAUTIFY_GRADIENTS: [string, string][] = [
  ['#a78bfa', '#60a5fa'], ['#f472b6', '#fb923c'], ['#34d399', '#3b82f6'], ['#fde68a', '#f472b6'],
  ['#93c5fd', '#c4b5fd'], ['#1e293b', '#475569'], ['#0f172a', '#6d28d9'], ['#e5e7eb', '#f9fafb'],
];

export interface BeautifyLayout {
  /** Output size, before any limit scaling. */
  width: number;
  height: number;
  /** The window (frame + screenshot) and the screenshot inside it. */
  window: Rect;
  image: Rect;
  /** Title bar height (0 without a frame). */
  bar: number;
  /** Pixels per unit (1/1000 of the window's longer side). */
  unit: number;
  radius: number;
}

const ASPECTS: Record<Exclude<BeautifyAspect, 'auto'>, number> = { '1:1': 1, '4:3': 4 / 3, '16:9': 16 / 9, '9:16': 9 / 16, '4:5': 4 / 5 };

/** Place a w×h screenshot. Pure, in output pixels at the screenshot's own resolution. */
export function beautifyLayout(w: number, h: number, o: BeautifyOptions): BeautifyLayout {
  // Bar height depends on the window size, which depends on the bar: size it from the screenshot.
  const u0 = Math.max(w, h) / 1000;
  const bar = o.frame === 'none' ? 0 : Math.round(Math.max(20, (o.frame === 'browser' ? 46 : 36) * u0));
  const win = { w, h: h + bar };
  const unit = Math.max(win.w, win.h) / 1000;
  const pad = Math.round((o.padding / 100) * Math.max(win.w, win.h));
  let W = win.w + 2 * pad, H = win.h + 2 * pad;
  if (o.aspect !== 'auto') {
    const r = ASPECTS[o.aspect];
    if (W / H < r) W = Math.round(H * r); else H = Math.round(W / r);
  }
  const x = Math.round((W - win.w) / 2), y = Math.round((H - win.h) / 2);
  const radius = Math.min(Math.round(o.radius * unit), Math.floor(Math.min(win.w, win.h) / 2));
  return { width: W, height: H, window: { x, y, ...win }, image: { x, y: y + bar, w, h }, bar, unit, radius };
}

/** Scale that keeps the output inside what browsers can draw (Safari: 16.7 MP; a little less, so rounded sides stay inside). */
export const beautifyScale = (l: BeautifyLayout) => limitScale(l.width, l.height, 16384, 16_600_000);

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

function roundRect(g: Ctx, b: Rect, r: number) {
  g.beginPath();
  g.roundRect(b.x, b.y, b.w, b.h, r);
}

/**
 * Draw the result into `g`, whose canvas is the layout size times `scale` (preview or export).
 * `src` is the screenshot at its own size.
 */
export function renderBeautify(g: Ctx, src: CanvasImageSource, l: BeautifyLayout, o: BeautifyOptions, scale = 1): void {
  g.save();
  g.setTransform(scale, 0, 0, scale, 0, 0);
  g.clearRect(0, 0, l.width, l.height);
  const bg = o.background;
  if (bg.kind === 'solid') { g.fillStyle = bg.colors[0]; g.fillRect(0, 0, l.width, l.height); }
  else if (bg.kind === 'gradient') {
    const grad = g.createLinearGradient(0, 0, l.width, l.height);
    grad.addColorStop(0, bg.colors[0]); grad.addColorStop(1, bg.colors[1]);
    g.fillStyle = grad; g.fillRect(0, 0, l.width, l.height);
  }

  const win = l.window, u = l.unit;
  const barColor = o.dark ? '#2b2d31' : '#eceef1';
  // Shadow, cast by the window shape.
  if (o.shadow !== 'none') {
    const strong = o.shadow === 'strong';
    g.save();
    g.shadowColor = `rgba(0,0,0,${strong ? 0.45 : 0.25})`;
    g.shadowBlur = (strong ? 70 : 40) * u * scale; // shadow sizes ignore the transform
    g.shadowOffsetY = (strong ? 26 : 14) * u * scale;
    g.fillStyle = l.bar ? barColor : '#fff';
    roundRect(g, win, l.radius); g.fill();
    g.restore();
  }

  g.save();
  roundRect(g, win, l.radius); g.clip();
  if (l.bar) {
    g.fillStyle = barColor;
    g.fillRect(win.x, win.y, win.w, l.bar + 1);
    // Traffic lights.
    const r = l.bar * 0.17, cy = win.y + l.bar / 2;
    ['#ff5f57', '#febc2e', '#28c840'].forEach((c, i) => {
      g.fillStyle = c;
      g.beginPath(); g.arc(win.x + l.bar * 0.62 + i * l.bar * 0.52, cy, r, 0, Math.PI * 2); g.fill();
    });
    if (o.frame === 'browser') {
      const pw = Math.min(win.w * 0.46, win.w - l.bar * 4.2), ph = l.bar * 0.56;
      if (pw > 0) {
        g.fillStyle = o.dark ? '#1e1f22' : '#ffffff';
        roundRect(g, { x: win.x + (win.w - pw) / 2, y: cy - ph / 2, w: pw, h: ph }, ph / 2); g.fill();
      }
    }
  }
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, l.image.x, l.image.y, l.image.w, l.image.h);
  g.restore();
  g.restore();
}
