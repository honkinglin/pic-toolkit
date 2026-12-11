/** Split an image into a grid (九宫格) or into pages of a long image, and social media size presets. */
import type { Rect } from './transform';

/** n+1 integer cut positions splitting [start, start+len) into n near-equal parts with no gaps. */
export function cuts(start: number, len: number, n: number): number[] {
  return Array.from({ length: n + 1 }, (_, i) => start + Math.round((i * len) / n));
}

/** Cells of `area` split into rows×cols, in reading order (row by row, left to right). */
export function gridCells(area: Rect, rows: number, cols: number): Rect[] {
  const xs = cuts(Math.round(area.x), Math.round(area.w), cols), ys = cuts(Math.round(area.y), Math.round(area.h), rows);
  const out: Rect[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) out.push({ x: xs[c]!, y: ys[r]!, w: xs[c + 1]! - xs[c]!, h: ys[r + 1]! - ys[r]! });
  return out;
}

/**
 * Split a tall image into full-width pages of aspect `aspect` (w/h), top to bottom. The last page is
 * shorter; a sliver under 15% of a page is added to the page before it instead.
 */
export function pageCells(W: number, H: number, aspect: number): Rect[] {
  const ph = Math.max(1, Math.round(W / aspect));
  let n = Math.max(1, Math.ceil(H / ph));
  if (n > 1 && H - (n - 1) * ph < ph * 0.15) n--;
  return Array.from({ length: n }, (_, i) => {
    const y = i * ph;
    return { x: 0, y, w: W, h: i === n - 1 ? H - y : ph };
  });
}

export type SocialId =
  | 'xhs' | 'douyin' | 'wechat-cover' | 'bilibili'
  | 'ig-square' | 'ig-portrait' | 'story' | 'yt-thumb' | 'x-post' | 'x-header' | 'linkedin-banner';

export interface SocialSize { id: SocialId; group: 'cn' | 'intl'; w: number; h: number }

/** Common upload sizes. Platforms accept other sizes too; these crop to the right shape at a good resolution. */
export const SOCIAL_SIZES: SocialSize[] = [
  { id: 'xhs', group: 'cn', w: 1080, h: 1440 },
  { id: 'douyin', group: 'cn', w: 1080, h: 1920 },
  { id: 'wechat-cover', group: 'cn', w: 900, h: 383 },
  { id: 'bilibili', group: 'cn', w: 1920, h: 1200 },
  { id: 'ig-square', group: 'intl', w: 1080, h: 1080 },
  { id: 'ig-portrait', group: 'intl', w: 1080, h: 1350 },
  { id: 'story', group: 'intl', w: 1080, h: 1920 },
  { id: 'yt-thumb', group: 'intl', w: 1280, h: 720 },
  { id: 'x-post', group: 'intl', w: 1600, h: 900 },
  { id: 'x-header', group: 'intl', w: 1500, h: 500 },
  { id: 'linkedin-banner', group: 'intl', w: 1584, h: 396 },
];
