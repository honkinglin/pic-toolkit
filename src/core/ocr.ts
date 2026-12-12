/**
 * Text recognition (OCR) with PaddleOCR PP-OCRv4 models: pure pre- and post-processing. The worker
 * (ocr.worker.ts) runs the two ONNX models in between:
 *   detection:   image → probability map of "text here" → boxes (DB post-processing)
 *   recognition: each box, cropped and straightened to 48 px high → characters (CTC decoding)
 */
import type { Pt } from './face';
import { warpQuad, type Pixels, type Quad } from './scan';

/** One recognised line. `quad` is in source-image pixels: top-left, top-right, bottom-right, bottom-left. */
export interface OcrLine { quad: Quad; text: string; score: number }

/** Detection input size: long side scaled into this range, then each side to a multiple of 32. */
export const OCR_DET_MIN = 640;
export const OCR_DET_MAX = 1600;
export const OCR_REC_HEIGHT = 48;
const REC_MIN_WIDTH = 320;
const REC_MAX_WIDTH = 3200;

export function detSize(w: number, h: number): { width: number; height: number } {
  const long = Math.max(w, h);
  const k = long > OCR_DET_MAX ? OCR_DET_MAX / long : long < OCR_DET_MIN ? OCR_DET_MIN / long : 1;
  const r32 = (v: number) => Math.max(32, Math.round((v * k) / 32) * 32);
  return { width: r32(w), height: r32(h) };
}

/** RGBA → planar BGR float32 (PaddleOCR is trained on OpenCV's BGR), normalised with ImageNet mean/std. */
export function detTensor(px: Pixels): Float32Array {
  const { data, width, height } = px;
  const n = width * height, out = new Float32Array(3 * n);
  const mean = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225];
  for (let i = 0; i < n; i++) {
    const r = data[i * 4]! / 255, g = data[i * 4 + 1]! / 255, b = data[i * 4 + 2]! / 255;
    out[i] = (b - mean[0]!) / std[0]!;
    out[n + i] = (g - mean[1]!) / std[1]!;
    out[2 * n + i] = (r - mean[2]!) / std[2]!;
  }
  return out;
}

// ---- geometry ----

function cross(o: Pt, a: Pt, b: Pt) { return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x); }

/** Convex hull (monotone chain), counter-clockwise in y-down coordinates. */
export function convexHull(pts: Pt[]): Pt[] {
  const p = [...pts].sort((a, b) => a.x - b.x || a.y - b.y);
  if (p.length < 3) return p;
  const lo: Pt[] = [], hi: Pt[] = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2]!, lo[lo.length - 1]!, q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]!; while (hi.length >= 2 && cross(hi[hi.length - 2]!, hi[hi.length - 1]!, q) <= 0) hi.pop(); hi.push(q); }
  return lo.slice(0, -1).concat(hi.slice(0, -1));
}

export interface RotRect { cx: number; cy: number; w: number; h: number; ux: number; uy: number }

/**
 * Minimum-area rectangle around points (rotating calipers over hull edges). `w` runs along (ux, uy), the
 * longer side, pointing right (ux ≥ 0), so text lines read left to right.
 */
export function minAreaRect(pts: Pt[]): RotRect {
  const hull = convexHull(pts);
  let best: RotRect = { cx: hull[0]?.x ?? 0, cy: hull[0]?.y ?? 0, w: 0, h: 0, ux: 1, uy: 0 };
  let bestArea = Infinity;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i]!, b = hull[(i + 1) % hull.length]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len === 0) continue;
    const ux = (b.x - a.x) / len, uy = (b.y - a.y) / len;
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (const q of hull) {
      const u = q.x * ux + q.y * uy, v = -q.x * uy + q.y * ux;
      if (u < minU) minU = u; if (u > maxU) maxU = u;
      if (v < minV) minV = v; if (v > maxV) maxV = v;
    }
    const area = (maxU - minU) * (maxV - minV);
    if (area < bestArea) {
      bestArea = area;
      const cu = (minU + maxU) / 2, cv = (minV + maxV) / 2;
      best = { cx: cu * ux - cv * uy, cy: cu * uy + cv * ux, w: maxU - minU, h: maxV - minV, ux, uy };
    }
  }
  // Long side along u, pointing right.
  let { w, h, ux, uy } = best;
  if (h > w) { [w, h] = [h, w]; [ux, uy] = [-uy, ux]; }
  if (ux < 0 || (ux === 0 && uy < 0)) { ux = -ux; uy = -uy; }
  return { ...best, w, h, ux, uy };
}

export function rectQuad(r: RotRect): Quad {
  const ax = (r.ux * r.w) / 2, ay = (r.uy * r.w) / 2; // half-width along u
  const bx = (-r.uy * r.h) / 2, by = (r.ux * r.h) / 2; // half-height along v (pointing down)
  return [
    { x: r.cx - ax - bx, y: r.cy - ay - by },
    { x: r.cx + ax - bx, y: r.cy + ay - by },
    { x: r.cx + ax + bx, y: r.cy + ay + by },
    { x: r.cx - ax + bx, y: r.cy - ay + by },
  ];
}

// ---- detection post-processing (DB) ----

export interface DbOptions { thresh: number; boxThresh: number; unclip: number; minSize: number; maxBoxes: number }
export const DB_DEFAULTS: DbOptions = { thresh: 0.3, boxThresh: 0.6, unclip: 1.5, minSize: 3, maxBoxes: 1000 };

/**
 * Text boxes from the detection probability map (`w`×`h`, values 0–1): pixels above `thresh` are grouped
 * into 8-connected regions; each region with a mean probability ≥ `boxThresh` becomes its minimum-area
 * rectangle, grown outward by area × unclip / perimeter (the model predicts shrunk text cores).
 * Returned in map coordinates.
 */
export function dbBoxes(prob: Float32Array, w: number, h: number, opts: Partial<DbOptions> = {}): { rect: RotRect; score: number }[] {
  const o = { ...DB_DEFAULTS, ...opts };
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  const out: { rect: RotRect; score: number }[] = [];
  for (let start = 0; start < w * h; start++) {
    if (seen[start] || prob[start]! <= o.thresh) continue;
    // Flood fill; keep each row's leftmost and rightmost pixel (enough for the hull).
    const rowMin = new Map<number, number>(), rowMax = new Map<number, number>();
    let sum = 0, count = 0;
    seen[start] = 1; stack.push(start);
    while (stack.length) {
      const i = stack.pop()!, x = i % w, y = (i - x) / w;
      sum += prob[i]!; count++;
      if (!(rowMin.get(y)! <= x)) rowMin.set(y, x);
      if (!(rowMax.get(y)! >= x)) rowMax.set(y, x);
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          const j = yy * w + xx;
          if (!seen[j] && prob[j]! > o.thresh) { seen[j] = 1; stack.push(j); }
        }
      }
    }
    if (count < 4 || sum / count < o.boxThresh) continue;
    const pts: Pt[] = [];
    for (const [y, x0] of rowMin) {
      const x1 = rowMax.get(y)! + 1;
      pts.push({ x: x0, y }, { x: x0, y: y + 1 }, { x: x1, y }, { x: x1, y: y + 1 });
    }
    const r = minAreaRect(pts);
    if (Math.min(r.w, r.h) < o.minSize) continue;
    const d = (r.w * r.h * o.unclip) / (2 * (r.w + r.h));
    out.push({ rect: { ...r, w: r.w + 2 * d, h: r.h + 2 * d }, score: sum / count });
    if (out.length >= o.maxBoxes) break;
  }
  return out;
}

/** Map a box from detection-map coordinates to the source image, clamped to it. */
export function scaleQuad(q: Quad, sx: number, sy: number, W: number, H: number): Quad {
  return q.map((p) => ({ x: Math.min(W, Math.max(0, p.x * sx)), y: Math.min(H, Math.max(0, p.y * sy)) })) as Quad;
}

// ---- recognition ----

/** Crop one line from the source, straightened and scaled to 48 px high, as the recognition input. */
export function recTensor(src: Pixels, q: Quad): { data: Float32Array; width: number } | null {
  const lw = (Math.hypot(q[1].x - q[0].x, q[1].y - q[0].y) + Math.hypot(q[2].x - q[3].x, q[2].y - q[3].y)) / 2;
  const lh = (Math.hypot(q[3].x - q[0].x, q[3].y - q[0].y) + Math.hypot(q[2].x - q[1].x, q[2].y - q[1].y)) / 2;
  if (lw < 2 || lh < 2) return null;
  const H = OCR_REC_HEIGHT;
  const cw = Math.min(REC_MAX_WIDTH, Math.max(8, Math.round((H * lw) / lh)));
  const width = Math.max(REC_MIN_WIDTH, cw);
  const crop = warpQuad(src, q, cw, H);
  const n = width * H, data = new Float32Array(3 * n); // padding stays 0 (= mid gray after normalising)
  for (let y = 0; y < H; y++) for (let x = 0; x < cw; x++) {
    const s = (y * cw + x) * 4, i = y * width + x;
    data[i] = crop[s + 2]! / 127.5 - 1;
    data[n + i] = crop[s + 1]! / 127.5 - 1;
    data[2 * n + i] = crop[s]! / 127.5 - 1;
  }
  return { data, width };
}

/**
 * Greedy CTC decoding of recognition output (`steps` × `classes`): best class per step, repeats merged,
 * blanks (class 0) dropped. Class i ≥ 1 is `chars[i - 1]`; PaddleOCR appends a space as the last class.
 *
 * The Chinese model often drops spaces between Latin words ("MeetingNotes") even though the space
 * class gets some probability between them (≈0.2, versus ≈0 between letters of one word). A space is put
 * back between two letters/digits when the space class goes above `SPACE_HINT` in between.
 */
/** Space-class probability between two letters above which a dropped space is put back. */
const SPACE_HINT = 0.1;

export function ctcDecode(probs: Float32Array, steps: number, classes: number, chars: string[]): { text: string; score: number } {
  const out: { c: string; t: number }[] = [];
  let sum = 0, prev = 0;
  for (let t = 0; t < steps; t++) {
    let best = 0, bp = -1;
    const off = t * classes;
    for (let c = 0; c < classes; c++) { const p = probs[off + c]!; if (p > bp) { bp = p; best = c; } }
    if (best !== 0 && best !== prev) { out.push({ c: chars[best - 1] ?? ' ', t }); sum += bp; }
    prev = best;
  }
  const space = chars.lastIndexOf(' ') + 1;
  const alnum = (c: string) => /[A-Za-z0-9]/.test(c);
  let text = '';
  out.forEach(({ c, t }, i) => {
    const p = out[i - 1];
    if (p && space > 0 && alnum(p.c) && alnum(c)) {
      let m = 0;
      for (let s = p.t + 1; s < t; s++) m = Math.max(m, probs[s * classes + space]!);
      if (m > SPACE_HINT) text += ' ';
    }
    text += c;
  });
  return { text, score: out.length ? sum / out.length : 0 };
}

// ---- layout ----

const lineHeight = (q: Quad) => (Math.hypot(q[3].x - q[0].x, q[3].y - q[0].y) + Math.hypot(q[2].x - q[1].x, q[2].y - q[1].y)) / 2;
const centerY = (q: Quad) => (q[0].y + q[1].y + q[2].y + q[3].y) / 4;
const left = (q: Quad) => Math.min(q[0].x, q[3].x);
const right = (q: Quad) => Math.max(q[1].x, q[2].x);

/** Group lines into rows (vertical centres within half a line height) in reading order. */
export function readingRows(lines: OcrLine[]): OcrLine[][] {
  const sorted = [...lines].sort((a, b) => centerY(a.quad) - centerY(b.quad));
  const rows: { cy: number; h: number; items: OcrLine[] }[] = [];
  for (const l of sorted) {
    const cy = centerY(l.quad), h = lineHeight(l.quad);
    const row = rows.find((r) => Math.abs(r.cy - cy) < Math.min(r.h, h) / 2);
    if (row) { row.items.push(l); row.cy = (row.cy * (row.items.length - 1) + cy) / row.items.length; row.h = Math.max(row.h, h); }
    else rows.push({ cy, h, items: [l] });
  }
  return rows.sort((a, b) => a.cy - b.cy).map((r) => r.items.sort((a, b) => left(a.quad) - left(b.quad)));
}

/**
 * Plain text: one row per line; pieces on the same row joined by a space when there is a visible gap.
 * A blank line marks a paragraph break, where the gap to the previous row is clearly larger than usual.
 */
export function linesToText(lines: OcrLine[]): string {
  const rows = readingRows(lines);
  const top = (r: OcrLine[]) => Math.min(...r.map((l) => Math.min(l.quad[0].y, l.quad[1].y)));
  const bottom = (r: OcrLine[]) => Math.max(...r.map((l) => Math.max(l.quad[2].y, l.quad[3].y)));
  const height = (r: OcrLine[]) => Math.max(...r.map((l) => lineHeight(l.quad)));
  const gaps = rows.slice(1).map((r, i) => top(r) - bottom(rows[i]!));
  const usual = gaps.length ? [...gaps].sort((a, b) => a - b)[gaps.length >> 1]! : 0;
  return rows
    .map((row, i) => {
      const text = row.reduce((s, l, j) => {
        if (j === 0) return l.text;
        const prev = row[j - 1]!;
        const gap = left(l.quad) - right(prev.quad);
        return s + (gap > lineHeight(l.quad) * 0.3 ? ' ' : '') + l.text;
      }, '');
      const brk = i > 0 && gaps[i - 1]! > Math.max(usual * 1.8, usual + height(row) * 0.6);
      return (brk ? '\n' : '') + text;
    })
    .join('\n');
}

// ---- ONNX metadata ----

/**
 * Key/value metadata of an ONNX model (ModelProto.metadata_props, field 14), read without a protobuf
 * library. PaddleOCR recognition models keep their character list under "character".
 */
export function onnxMetadata(bytes: Uint8Array): Record<string, string> {
  const out: Record<string, string> = {};
  const dec = new TextDecoder();
  const varint = (b: Uint8Array, p: { i: number }) => {
    let r = 0, m = 1, c: number;
    do { c = b[p.i++]!; r += (c & 0x7f) * m; m *= 128; } while (c & 0x80);
    return r;
  };
  const walk = (b: Uint8Array, cb: (field: number, body: Uint8Array) => void) => {
    const p = { i: 0 };
    while (p.i < b.length) {
      const key = varint(b, p), field = Math.floor(key / 8), type = key & 7;
      if (type === 0) varint(b, p);
      else if (type === 1) p.i += 8;
      else if (type === 5) p.i += 4;
      else if (type === 2) { const n = varint(b, p); cb(field, b.subarray(p.i, p.i + n)); p.i += n; }
      else throw new Error(`Unsupported protobuf wire type ${type}`);
    }
  };
  walk(bytes, (f, body) => {
    if (f !== 14) return;
    let k = '', v = '';
    walk(body, (f2, b2) => { if (f2 === 1) k = dec.decode(b2); else if (f2 === 2) v = dec.decode(b2); });
    out[k] = v;
  });
  return out;
}

const CJK = /[　-〿぀-ヿ㐀-鿿豈-﫿＀-￯]/;

/**
 * Re-flow recognised lines into paragraphs for copying: lines are joined with nothing between CJK text,
 * a space between Latin words, and a word hyphenated across lines is rejoined. Blank lines are kept as
 * paragraph breaks.
 */
export function joinParagraph(text: string): string {
  return text.split(/\n{2,}/).map((para) => para.split('\n').map((l) => l.trim()).filter(Boolean).reduce((s, l) => {
    if (!s) return l;
    const a = s.at(-1)!, b = l[0]!;
    if (a === '-' && /[A-Za-z]/.test(s.at(-2) ?? '') && /[a-z]/.test(b)) return s.slice(0, -1) + l;
    return s + (CJK.test(a) || CJK.test(b) ? '' : ' ') + l;
  }, '')).join('\n\n');
}
