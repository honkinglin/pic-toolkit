/** Pure geometry for watermarks. Sizes are pixels unless noted. */
export type Anchor = 'tl' | 'tc' | 'tr' | 'ml' | 'mc' | 'mr' | 'bl' | 'bc' | 'br';
export const ANCHORS: Anchor[] = ['tl', 'tc', 'tr', 'ml', 'mc', 'mr', 'bl', 'bc', 'br'];

export interface WatermarkSpec {
  kind: 'text' | 'image';
  text: string;
  color: string;
  bold: boolean;
  shadow: boolean;
  /** % of the image's shorter side: font size for text, width for a logo. */
  size: number;
  /** 0–1 */
  opacity: number;
  /** degrees, clockwise */
  rotation: number;
  position: Anchor | 'tile';
  /** % of the shorter side, distance from the edges for anchored marks. */
  margin: number;
  /** Tile spacing as a multiple of the mark's size. */
  spacing: number;
}

export const DEFAULT_WATERMARK: WatermarkSpec = {
  kind: 'text', text: '© Watermark', color: '#ffffff', bold: true, shadow: true,
  size: 6, opacity: 0.6, rotation: 0, position: 'br', margin: 3, spacing: 1.2,
};

/** Axis-aligned bounding box of a w×h box rotated by `deg`. */
export function rotatedBox(w: number, h: number, deg: number): { w: number; h: number } {
  const r = (deg * Math.PI) / 180;
  const c = Math.abs(Math.cos(r)), s = Math.abs(Math.sin(r));
  return { w: w * c + h * s, h: w * s + h * c };
}

/** Center point for a mark whose (rotated) bounding box is boxW×boxH, kept `margin` px from the edges. */
export function anchorCenter(W: number, H: number, boxW: number, boxH: number, anchor: Anchor, margin: number): { x: number; y: number } {
  const col = anchor[1] === 'l' ? 0 : anchor[1] === 'c' ? 1 : 2;
  const row = anchor[0] === 't' ? 0 : anchor[0] === 'm' ? 1 : 2;
  const x = col === 0 ? margin + boxW / 2 : col === 1 ? W / 2 : W - margin - boxW / 2;
  const y = row === 0 ? margin + boxH / 2 : row === 1 ? H / 2 : H - margin - boxH / 2;
  return { x, y };
}

/**
 * Grid of mark centers, in a frame centered on the image (origin = image center), that covers
 * the whole image even after rotating the frame. Every other row is offset by half a step.
 */
export function tileGrid(W: number, H: number, stepX: number, stepY: number): { x: number; y: number }[] {
  const half = Math.hypot(W, H) / 2 + Math.max(stepX, stepY);
  const pts: { x: number; y: number }[] = [];
  const rows = Math.ceil(half / stepY);
  const cols = Math.ceil(half / stepX) + 1;
  for (let r = -rows; r <= rows; r++) {
    const off = (r & 1) * (stepX / 2);
    for (let c = -cols; c <= cols; c++) pts.push({ x: c * stepX + off, y: r * stepY });
  }
  return pts;
}

/** Base length for relative sizes: the shorter side. */
export const unitOf = (W: number, H: number) => Math.min(W, H) / 100;
