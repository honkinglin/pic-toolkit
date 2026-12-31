/**
 * Image annotation: arrows, boxes, ellipses, freehand and highlighter strokes, text and numbered steps.
 * Marks live in image pixels, so the preview and the full-size export draw the same picture.
 */
import type { Pt } from './face';
import type { Rect } from './transform';

export type MarkKind = 'arrow' | 'rect' | 'ellipse' | 'pen' | 'highlight' | 'text' | 'step';
export interface Mark {
  kind: MarkKind;
  /** Arrow: tail, tip. Rect, ellipse: two opposite corners. Strokes: the path. Text: top left. Step: center. */
  pts: Pt[];
  color: string;
  /** 1–8, relative to the image, so size 3 looks alike on a small screenshot and a large photo. */
  size: number;
  text?: string;
  /** Text on a filled box instead of text with an outline. */
  plate?: boolean;
}
/** Width of a line of text in the annotation font at 1 px size. */
export type MeasureText = (line: string) => number;

export const MARK_SIZE = { min: 1, max: 8 } as const;
export const MARK_FONT = 'system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';
export const MARK_WEIGHT = 600;
export const MARK_LINE = 1.25;
const PLATE_PAD = 0.3;

/** What one step of `size` is worth in image pixels. Long screenshots go by their width, not their length. */
export const markUnit = (W: number, H: number) => Math.max(0.6, Math.max(Math.min(W, H), Math.max(W, H) / 6) / 400);
export const strokeWidth = (m: Pick<Mark, 'kind' | 'size'>, unit: number) => (m.kind === 'highlight' ? unit * (8 + 4 * m.size) : unit * (0.4 + 0.9 * m.size));
export const fontSize = (size: number, unit: number) => unit * (5 + 4 * size);
export const stepRadius = (size: number, unit: number) => unit * (4 + 2.6 * size);

/** Black or white, whichever reads better on `color` (#rrggbb). */
export function inkOn(color: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => { const v = parseInt(color.slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! > 0.36 ? '#111111' : '#ffffff';
}

/** The number a step shows: its place among the steps, so deleting one renumbers the rest. */
export const stepNumber = (marks: Mark[], i: number) => marks.slice(0, i + 1).filter((m) => m.kind === 'step').length;

const lines = (m: Mark) => (m.text ?? '').split('\n');

/** The area a mark covers, including the thickness of its lines. */
export function markBox(m: Mark, unit: number, measure: MeasureText): Rect {
  const p = m.pts[0]!;
  if (m.kind === 'text') {
    const fs = fontSize(m.size, unit), pad = m.plate ? fs * PLATE_PAD : 0;
    return { x: p.x - pad, y: p.y - pad / 2, w: Math.max(0.5, ...lines(m).map(measure)) * fs + 2 * pad, h: lines(m).length * MARK_LINE * fs + pad };
  }
  if (m.kind === 'step') {
    const r = stepRadius(m.size, unit);
    return { x: p.x - r, y: p.y - r, w: 2 * r, h: 2 * r };
  }
  const o = strokeWidth(m, unit) * (m.kind === 'arrow' ? 1.6 : 0.5);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const q of m.pts) { x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y); }
  return { x: x0 - o, y: y0 - o, w: x1 - x0 + 2 * o, h: y1 - y0 + 2 * o };
}

function toSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

/** The path of a mark as line segments (text and steps have none). */
function outline(m: Mark): Pt[] {
  const [a, b] = [m.pts[0]!, m.pts[1] ?? m.pts[0]!];
  if (m.kind === 'rect') return [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }, a];
  if (m.kind === 'ellipse') {
    const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
    return Array.from({ length: 49 }, (_, i) => ({ x: cx + ((b.x - a.x) / 2) * Math.cos((i * Math.PI) / 24), y: cy + ((b.y - a.y) / 2) * Math.sin((i * Math.PI) / 24) }));
  }
  return m.pts;
}

/** Is `p` on the mark (within `tol`)? Boxes and ellipses are hollow: inside them you can draw or pick something else. */
export function hitsMark(m: Mark, p: Pt, tol: number, unit: number, measure: MeasureText): boolean {
  if (m.kind === 'text' || m.kind === 'step') {
    const b = markBox(m, unit, measure);
    return p.x >= b.x - tol && p.x <= b.x + b.w + tol && p.y >= b.y - tol && p.y <= b.y + b.h + tol;
  }
  const path = outline(m), reach = strokeWidth(m, unit) / 2 + tol;
  if (path.length === 1) return Math.hypot(p.x - path[0]!.x, p.y - path[0]!.y) <= reach;
  return path.some((q, i) => i > 0 && toSegment(p, path[i - 1]!, q) <= reach);
}

/** Index of the topmost mark at `p`, or -1. */
export function markAt(marks: Mark[], p: Pt, tol: number, unit: number, measure: MeasureText): number {
  for (let i = marks.length - 1; i >= 0; i--) if (hitsMark(marks[i]!, p, tol, unit, measure)) return i;
  return -1;
}

/** Move a mark; its middle stays on the image, so it can't get lost. */
export function moveMark(m: Mark, dx: number, dy: number, W: number, H: number, unit: number, measure: MeasureText): Mark {
  const b = markBox(m, unit, measure), cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  const x = Math.max(0, Math.min(W, cx + dx)) - cx, y = Math.max(0, Math.min(H, cy + dy)) - cy;
  return { ...m, pts: m.pts.map((p) => ({ x: p.x + x, y: p.y + y })) };
}

/** Shift text that runs over the edge back inside, as far as it fits. */
export function fitText(m: Mark, W: number, H: number, unit: number, measure: MeasureText): Mark {
  const b = markBox(m, unit, measure);
  const dx = Math.max(0, Math.min(b.x, W - b.w)) - b.x, dy = Math.max(0, Math.min(b.y, H - b.h)) - b.y;
  return dx || dy ? { ...m, pts: [{ x: m.pts[0]!.x + dx, y: m.pts[0]!.y + dy }] } : m;
}

/** Points that can be dragged to reshape a mark: the ends of an arrow, the corners of a box. */
export function markHandles(m: Mark): Pt[] {
  const [a, b] = m.pts;
  if (m.kind === 'arrow') return [a!, b!];
  return m.kind === 'rect' || m.kind === 'ellipse' ? [a!, { x: b!.x, y: a!.y }, b!, { x: a!.x, y: b!.y }] : [];
}

/** Put handle `h` (index in `markHandles`) at `p`. */
export function dragHandle(m: Mark, h: number, p: Pt, straight = false): Mark {
  if (m.kind === 'arrow') {
    const other = m.pts[1 - h]!, to = straight ? straighten(other, p, m.kind) : p;
    return { ...m, pts: h ? [other, to] : [to, other] };
  }
  // The opposite corner stays.
  const c = markHandles(m), fixed = c[(h + 2) % 4]!;
  return { ...m, pts: [fixed, straight ? straighten(fixed, p, m.kind) : p] };
}

/** With Shift: arrows and highlighter strokes in 45° steps, squares and circles. */
export function straighten(a: Pt, b: Pt, kind: MarkKind): Pt {
  const dx = b.x - a.x, dy = b.y - a.y;
  if (kind === 'rect' || kind === 'ellipse') {
    const s = Math.max(Math.abs(dx), Math.abs(dy));
    return { x: a.x + (dx < 0 ? -s : s), y: a.y + (dy < 0 ? -s : s) };
  }
  const len = Math.hypot(dx, dy), t = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
  return { x: a.x + len * Math.cos(t), y: a.y + len * Math.sin(t) };
}

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

function drawMark(ctx: Ctx, m: Mark, unit: number, measure: MeasureText, n: number) {
  const w = strokeWidth(m, unit), a = m.pts[0]!, b = m.pts[1] ?? a;
  ctx.save();
  ctx.strokeStyle = ctx.fillStyle = m.color;
  ctx.lineWidth = w; ctx.lineCap = ctx.lineJoin = 'round';
  ctx.beginPath();
  if (m.kind === 'arrow') {
    const len = Math.hypot(b.x - a.x, b.y - a.y), head = Math.min(w * 4.2, len * 0.7), t = Math.atan2(b.y - a.y, b.x - a.x);
    const at = (d: number, side: number): [number, number] => [b.x - d * Math.cos(t) - side * Math.sin(t), b.y - d * Math.sin(t) + side * Math.cos(t)];
    ctx.moveTo(a.x, a.y); ctx.lineTo(...at(head * 0.8, 0)); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(...at(head, head * 0.42)); ctx.lineTo(...at(head * 0.8, 0)); ctx.lineTo(...at(head, -head * 0.42)); ctx.closePath();
    ctx.lineWidth = w * 0.4; ctx.fill(); ctx.stroke();
  } else if (m.kind === 'rect') {
    ctx.rect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y)); ctx.stroke();
  } else if (m.kind === 'ellipse') {
    ctx.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, Math.abs(b.x - a.x) / 2, Math.abs(b.y - a.y) / 2, 0, 0, Math.PI * 2); ctx.stroke();
  } else if (m.kind === 'pen' || m.kind === 'highlight') {
    // One path, so a highlighter stroke doesn't get darker where it crosses itself.
    if (m.kind === 'highlight') { ctx.globalAlpha = 0.4; ctx.lineCap = 'butt'; }
    ctx.moveTo(a.x, a.y);
    for (let i = 1; i < m.pts.length - 1; i++) { const p = m.pts[i]!, q = m.pts[i + 1]!; ctx.quadraticCurveTo(p.x, p.y, (p.x + q.x) / 2, (p.y + q.y) / 2); }
    const end = m.pts[m.pts.length - 1]!;
    ctx.lineTo(end.x, end.y); ctx.stroke();
  } else if (m.kind === 'step') {
    const r = stepRadius(m.size, unit), ink = inkOn(m.color);
    ctx.arc(a.x, a.y, r * 0.94, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = ink; ctx.lineWidth = r * 0.12; ctx.stroke();
    const fs = r * (n > 99 ? 0.8 : n > 9 ? 1 : 1.2);
    ctx.fillStyle = ink; ctx.font = `700 ${fs}px ${MARK_FONT}`; ctx.textAlign = 'center';
    ctx.fillText(String(n), a.x, a.y + fs * 0.355);
  } else {
    const fs = fontSize(m.size, unit), ink = inkOn(m.color);
    if (m.plate) {
      const p = markBox(m, unit, measure), r = fs * 0.2;
      ctx.moveTo(p.x + r, p.y);
      ctx.arcTo(p.x + p.w, p.y, p.x + p.w, p.y + p.h, r); ctx.arcTo(p.x + p.w, p.y + p.h, p.x, p.y + p.h, r);
      ctx.arcTo(p.x, p.y + p.h, p.x, p.y, r); ctx.arcTo(p.x, p.y, p.x + p.w, p.y, r);
      ctx.fill(); ctx.fillStyle = ink;
    }
    ctx.font = `${MARK_WEIGHT} ${fs}px ${MARK_FONT}`;
    ctx.strokeStyle = ink; ctx.lineWidth = fs * 0.14;
    lines(m).forEach((s, i) => {
      const y = a.y + (i + 0.5) * MARK_LINE * fs + fs * 0.35;
      if (!m.plate) ctx.strokeText(s, a.x, y); // an outline keeps the text readable on any picture
      ctx.fillText(s, a.x, y);
    });
  }
  ctx.restore();
}

/** Draw the marks, given in image pixels, on a canvas showing the image at `scale`. `skip`: a mark to leave out. */
export function drawMarks(ctx: Ctx, marks: Mark[], unit: number, measure: MeasureText, scale = 1, skip = -1) {
  ctx.save();
  ctx.scale(scale, scale);
  marks.forEach((m, i) => { if (i !== skip) drawMark(ctx, m, unit, measure, m.kind === 'step' ? stepNumber(marks, i) : 0); });
  ctx.restore();
}
