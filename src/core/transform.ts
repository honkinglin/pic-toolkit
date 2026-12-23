/** Pure geometry for the crop & rotate tool. All units are image pixels. */
export interface Rect { x: number; y: number; w: number; h: number }
export type Rotation = 0 | 90 | 180 | 270;
export interface Orientation { rotation: Rotation; flipH: boolean; flipV: boolean }
export type Handle = 'move' | 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

export const IDENTITY: Orientation = { rotation: 0, flipH: false, flipV: false };

export function orientedSize(w: number, h: number, rotation: Rotation): [number, number] {
  return rotation === 90 || rotation === 270 ? [h, w] : [w, h];
}

export function rotate(rotation: Rotation, delta: 90 | -90): Rotation {
  return ((rotation + delta + 360) % 360) as Rotation;
}

export const fullRect = (W: number, H: number): Rect => ({ x: 0, y: 0, w: W, h: H });

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Largest rect with the given aspect (w/h) that fits in W×H, centered on `around` (or the image). */
export function fitAspectRect(W: number, H: number, aspect: number, around?: Rect): Rect {
  let w = W, h = W / aspect;
  if (h > H) { h = H; w = H * aspect; }
  if (around) {
    // keep roughly the same area the user had selected
    const area = Math.max(1, around.w * around.h);
    const k = Math.min(1, Math.sqrt(area / (w * h)));
    w *= k; h *= k;
    const cx = clamp(around.x + around.w / 2, w / 2, W - w / 2);
    const cy = clamp(around.y + around.h / 2, h / 2, H - h / 2);
    return { x: cx - w / 2, y: cy - h / 2, w, h };
  }
  return { x: (W - w) / 2, y: (H - h) / 2, w, h };
}

export function normalizeRect(r: Rect, W: number, H: number, min = 1): Rect {
  const w = clamp(Math.round(r.w), min, W);
  const h = clamp(Math.round(r.h), min, H);
  return { x: clamp(Math.round(r.x), 0, W - w), y: clamp(Math.round(r.y), 0, H - h), w, h };
}

/**
 * Arrow keys on a box: move it, or with Shift resize it from the bottom-right corner, by 1% of the image.
 * Returns null for other keys. Same limits as dragging.
 */
export function nudgeRect(r: Rect, key: string, resize: boolean, W: number, H: number, aspect: number | null = null, min = 8): Rect | null {
  const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[key];
  if (!dir) return null;
  const step = Math.max(1, Math.round(Math.max(W, H) / 100));
  const dx = dir[0]! * step, dy = dir[1]! * step;
  if (!resize) return dragRect(r, 'move', dx, dy, W, H, aspect, min);
  // With a fixed ratio both sides change together, whichever arrow is pressed.
  return aspect ? dragRect(r, 'se', dx + dy, (dx + dy) / aspect, W, H, aspect, min) : dragRect(r, 'se', dx, dy, W, H, null, min);
}

/**
 * Apply a drag of (dx, dy) image pixels to `start` for the given handle.
 * `aspect` (w/h) locks the ratio; the rect is always kept inside W×H.
 */
export function dragRect(start: Rect, handle: Handle, dx: number, dy: number, W: number, H: number, aspect: number | null = null, min = 8): Rect {
  if (handle === 'move') {
    return { ...start, x: clamp(start.x + dx, 0, W - start.w), y: clamp(start.y + dy, 0, H - start.h) };
  }
  const hasE = handle.includes('e'), hasW = handle.includes('w'), hasN = handle.includes('n'), hasS = handle.includes('s');

  if (!aspect) {
    let x0 = start.x, x1 = start.x + start.w, y0 = start.y, y1 = start.y + start.h;
    if (hasW) x0 = clamp(x0 + dx, 0, x1 - min);
    if (hasE) x1 = clamp(x1 + dx, x0 + min, W);
    if (hasN) y0 = clamp(y0 + dy, 0, y1 - min);
    if (hasS) y1 = clamp(y1 + dy, y0 + min, H);
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }

  const cx = start.x + start.w / 2, cy = start.y + start.h / 2;
  const maxW = hasE ? W - start.x : hasW ? start.x + start.w : 2 * Math.min(cx, W - cx);
  const maxH = hasS ? H - start.y : hasN ? start.y + start.h : 2 * Math.min(cy, H - cy);
  const fromX = start.w + (hasE ? dx : hasW ? -dx : 0);
  const fromY = (start.h + (hasS ? dy : hasN ? -dy : 0)) * aspect;
  const horizontal = hasE || hasW, vertical = hasN || hasS;
  let w = horizontal && vertical ? Math.max(fromX, fromY) : horizontal ? fromX : fromY;
  const wMin = Math.max(min, min * aspect);
  w = clamp(w, wMin, Math.max(wMin, Math.min(maxW, maxH * aspect)));
  const h = w / aspect;
  const x = hasE ? start.x : hasW ? start.x + start.w - w : clamp(cx - w / 2, 0, W - w);
  const y = hasS ? start.y : hasN ? start.y + start.h - h : clamp(cy - h / 2, 0, H - h);
  return { x, y, w, h };
}
