/**
 * Layout maths for the photo collage. A template is a frame split into parts side by side or stacked, each of
 * which can be split again: so gaps are the same everywhere, and every split can be moved. No DOM.
 */
import type { Rect } from './transform';

/** null: a photo. Otherwise parts next to each other (`row`) or below each other (`col`), sized by weight. */
export type Split = null | { dir: 'row' | 'col'; parts: { w: number; node: Split }[] };

const split = (dir: 'row' | 'col') => (...parts: (Split | [number, Split])[]): Split =>
  ({ dir, parts: parts.map((p) => (Array.isArray(p) ? { w: p[0], node: p[1] } : { w: 1, node: p })) });
const row = split('row'), col = split('col');
/** n photos in one line. */
const line = (dir: 'row' | 'col', n: number): Split => (n === 1 ? null : split(dir)(...Array.from({ length: n }, () => null)));
/** Lines of photos below each other, with this many in each; `cols`: the same turned by 90°. */
const rows = (...n: number[]) => col(...n.map((k) => line('row', k)));
const cols = (...n: number[]) => row(...n.map((k) => line('col', k)));

const TEMPLATES: Record<number, Split[]> = {
  1: [null],
  2: [row(null, null), col(null, null), row([2, null], null), row(null, [2, null]), col([2, null], null), col(null, [2, null])],
  3: [cols(1, 2), rows(1, 2), cols(2, 1), rows(2, 1), row([2, null], line('col', 2)), col([2, null], line('row', 2)), line('row', 3), line('col', 3)],
  4: [rows(2, 2), row([2, null], line('col', 3)), col([2, null], line('row', 3)), col(row([2, null], null), row(null, [2, null])), rows(1, 2, 1), cols(1, 2, 1), line('row', 4), line('col', 4)],
  5: [rows(2, 3), rows(3, 2), cols(2, 3), cols(3, 2), row([2, null], line('col', 2), line('col', 2)), col([2, null], line('row', 2), line('row', 2)), rows(2, 1, 2), cols(2, 1, 2)],
  6: [rows(3, 3), rows(2, 2, 2), row([2, col([2, null], line('row', 2))], line('col', 3)), rows(1, 2, 3), rows(3, 2, 1), rows(2, 4), cols(1, 2, 3)],
  7: [rows(2, 3, 2), rows(1, 3, 3), rows(3, 1, 3), rows(3, 4), cols(2, 3, 2), cols(3, 1, 3)],
  8: [rows(2, 3, 3), rows(3, 2, 3), rows(4, 4), rows(2, 2, 2, 2), rows(2, 4, 2), cols(3, 2, 3)],
  9: [rows(3, 3, 3), rows(2, 3, 4), rows(4, 1, 4), cols(2, 3, 4), rows(2, 2, 3, 2)],
};
/** Most photos in one collage. */
export const COLLAGE_MAX = 20;

/** n photos over `lines` lines, as even as can be, fuller lines last. */
const even = (n: number, lines: number) => Array.from({ length: lines }, (_, i) => Math.floor((n + i) / lines));

/** The templates for n photos, the most common one first. */
export function collageTemplates(n: number): Split[] {
  if (n < 1) return [];
  if (TEMPLATES[n]) return TEMPLATES[n]!;
  const r = Math.round(Math.sqrt(n));
  return [rows(...even(n, r)), rows(...even(n, r + 1)), cols(...even(n, r)), cols(...even(n, r + 1))];
}

export interface CollageFrame { width: number; height: number; gap: number; margin: number }
/** The line between two parts that can be moved: its place, and the way to it in the tree. */
export interface Divider { path: number[]; index: number; dir: 'row' | 'col'; rect: Rect; /** Start and total length of the two parts it lies between, the gap not counted. */ span: [number, number]; /** Where it stands within them, 0–1. */ at: number }

/** Where every photo and every movable line goes. Photos in reading order of the tree. */
export function collageLayout(tree: Split, f: CollageFrame): { cells: Rect[]; dividers: Divider[] } {
  const cells: Rect[] = [], dividers: Divider[] = [];
  const walk = (node: Split, r: Rect, path: number[]) => {
    if (!node) { cells.push(r); return; }
    const across = node.dir === 'row', n = node.parts.length;
    const full = across ? r.w : r.h, gap = Math.min(f.gap, (full * 0.5) / (n - 1));
    const total = node.parts.reduce((t, p) => t + p.w, 0), room = full - gap * (n - 1);
    let at = across ? r.x : r.y;
    node.parts.forEach((p, i) => {
      const len = (room * p.w) / total;
      walk(p.node, across ? { x: at, y: r.y, w: len, h: r.h } : { x: r.x, y: at, w: r.w, h: len }, [...path, i]);
      at += len;
      if (i < n - 1) {
        const both = p.w + node.parts[i + 1]!.w;
        dividers.push({ path, index: i, dir: node.dir, span: [at - len, (room * both) / total], at: p.w / both, rect: across ? { x: at, y: r.y, w: gap, h: r.h } : { x: r.x, y: at, w: r.w, h: gap } });
      }
      at += gap;
    });
  };
  const m = Math.min(f.margin, Math.min(f.width, f.height) * 0.4);
  walk(tree, { x: m, y: m, w: f.width - 2 * m, h: f.height - 2 * m }, []);
  return { cells, dividers };
}

/** Neither part gets smaller than this share of the two. */
const MIN_SHARE = 0.15;

/** The tree with the line after part `index` at `at` (0–1 of the two parts it lies between). */
export function moveDivider(tree: Split, path: number[], index: number, at: number): Split {
  if (!tree) return tree;
  if (path.length) {
    const [i, ...rest] = path;
    return { ...tree, parts: tree.parts.map((p, k) => (k === i ? { ...p, node: moveDivider(p.node, rest, index, at) } : p)) };
  }
  const both = tree.parts[index]!.w + tree.parts[index + 1]!.w, share = Math.min(1 - MIN_SHARE, Math.max(MIN_SHARE, at));
  return { ...tree, parts: tree.parts.map((p, k) => (k === index ? { ...p, w: both * share } : k === index + 1 ? { ...p, w: both * (1 - share) } : p)) };
}

/** How a photo sits in its cell: enlarged beyond just covering it, and which part shows (0 = left/top, 1 = right/bottom). */
export interface PhotoView { zoom: number; x: number; y: number }
export const CENTERED: PhotoView = { zoom: 1, x: 0.5, y: 0.5 };
export const COLLAGE_ZOOM_MAX = 4;

/** The part of a w×h photo that fills a cell. */
export function coverCrop(w: number, h: number, cell: { w: number; h: number }, v: PhotoView = CENTERED): Rect {
  const k = Math.max(cell.w / w, cell.h / h) * Math.max(1, v.zoom);
  const cw = Math.min(w, cell.w / k), ch = Math.min(h, cell.h / k);
  return { x: (w - cw) * v.x, y: (h - ch) * v.y, w: cw, h: ch };
}

/** The view after dragging the photo by dx, dy (in the cell's units). Its edges never come inside the cell. */
export function panView(w: number, h: number, cell: { w: number; h: number }, v: PhotoView, dx: number, dy: number): PhotoView {
  const c = coverCrop(w, h, cell, v), k = cell.w / c.w;
  const go = (at: number, d: number, hidden: number) => (hidden * k < 0.5 ? at : Math.min(1, Math.max(0, at - d / (hidden * k))));
  return { ...v, x: go(v.x, dx, w - c.w), y: go(v.y, dy, h - c.h) };
}
