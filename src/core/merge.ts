import { canvasScale } from './canvas-limit';

/** Pure layout maths for the image-merge tool. No DOM. */
export interface Size { w: number; h: number }
export type MergeLayout = 'vertical' | 'horizontal' | 'grid';
/** max: scale to the largest image, min: scale to the smallest, original: never rescale. */
export type MergeMatch = 'max' | 'min' | 'original';

export interface MergeOptions {
  layout: MergeLayout;
  match: MergeMatch;
  gap: number;
  padding: number;
  /** Grid only. */
  columns: number;
}

export interface Placement { index: number; x: number; y: number; w: number; h: number }
export interface MergeLayoutResult {
  width: number;
  height: number;
  placements: Placement[];
  /** <1 when the full-size result would exceed canvas limits; apply when exporting. */
  limitScale: number;
}

export const MAX_SIDE = 16384;
export const MAX_PIXELS = 100_000_000;

export function limitScale(w: number, h: number, maxSide = MAX_SIDE, maxPixels = MAX_PIXELS): number {
  if (w <= 0 || h <= 0) return 1;
  return Math.min(1, maxSide / Math.max(w, h), Math.sqrt(maxPixels / (w * h)));
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export function computeLayout(sizes: Size[], o: MergeOptions): MergeLayoutResult {
  const n = sizes.length;
  if (!n) return { width: 0, height: 0, placements: [], limitScale: 1 };
  const gap = Math.max(0, o.gap), pad = Math.max(0, o.padding);
  const maxW = Math.max(...sizes.map((s) => s.w)), minW = Math.min(...sizes.map((s) => s.w));
  const maxH = Math.max(...sizes.map((s) => s.h)), minH = Math.min(...sizes.map((s) => s.h));
  const placements: Placement[] = [];
  let width = 0, height = 0;

  if (o.layout === 'vertical') {
    const target = o.match === 'min' ? minW : maxW;
    let y = pad;
    sizes.forEach((s, i) => {
      const k = o.match === 'original' ? 1 : target / s.w;
      const w = s.w * k, h = s.h * k;
      placements.push({ index: i, x: pad + (target - w) / 2, y, w, h });
      y += h + gap;
    });
    width = target + 2 * pad;
    height = y - gap + pad;
  } else if (o.layout === 'horizontal') {
    const target = o.match === 'min' ? minH : maxH;
    let x = pad;
    sizes.forEach((s, i) => {
      const k = o.match === 'original' ? 1 : target / s.h;
      const w = s.w * k, h = s.h * k;
      placements.push({ index: i, x, y: pad + (target - h) / 2, w, h });
      x += w + gap;
    });
    width = x - gap + pad;
    height = target + 2 * pad;
  } else {
    const cols = clamp(Math.round(o.columns) || 1, 1, n);
    const rows = Math.ceil(n / cols);
    const cellW = o.match === 'min' ? minW : maxW;
    const cellH = o.match === 'min' ? minH : maxH;
    sizes.forEach((s, i) => {
      const k = o.match === 'original' ? 1 : Math.min(cellW / s.w, cellH / s.h);
      const w = s.w * k, h = s.h * k;
      const c = i % cols, r = Math.floor(i / cols);
      placements.push({ index: i, x: pad + c * (cellW + gap) + (cellW - w) / 2, y: pad + r * (cellH + gap) + (cellH - h) / 2, w, h });
    });
    width = cols * cellW + (cols - 1) * gap + 2 * pad;
    height = rows * cellH + (rows - 1) * gap + 2 * pad;
  }
  const k = limitScale(width, height);
  return { width, height, placements, limitScale: k * canvasScale(width * k, height * k) };
}

/** Move an item inside a list (used by drag-to-reorder). */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return [...list];
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item!);
  return next;
}
