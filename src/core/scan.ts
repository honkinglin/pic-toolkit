/**
 * Document scanning: find the paper in a photo, flatten it (perspective correction) and clean it up
 * (even out lighting and shadows so the paper turns white). Pure pixel math on RGBA buffers, no OpenCV.
 */
import type { Pt } from './face';

/** Corners in order: top-left, top-right, bottom-right, bottom-left. */
export type Quad = [Pt, Pt, Pt, Pt];
export type ScanFilter = 'original' | 'enhance' | 'gray' | 'bw';
export type ScanShape = 'auto' | 'a4';

export interface Pixels { data: Uint8ClampedArray; width: number; height: number }

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/** Corners inset by `f` of each side: the starting frame when nothing is detected. */
export function insetQuad(w: number, h: number, f = 0.04): Quad {
  const x0 = w * f, y0 = h * f, x1 = w * (1 - f), y1 = h * (1 - f);
  return [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
}

/** Signed area (shoelace); positive for clockwise corners in image coordinates (y down). */
export function quadArea(q: Quad): number {
  let a = 0;
  for (let i = 0; i < 4; i++) { const p = q[i]!, n = q[(i + 1) % 4]!; a += p.x * n.y - n.x * p.y; }
  return a / 2;
}

/** All turns the same way, so the corners form a convex quadrilateral (not crossed). */
export function isConvex(q: Quad): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i]!, b = q[(i + 1) % 4]!, c = q[(i + 2) % 4]!;
    const z = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(z) < 1e-9) return false;
    if (sign && Math.sign(z) !== sign) return false;
    sign = Math.sign(z);
  }
  return true;
}

/** Put four points in TL, TR, BR, BL order (clockwise from the one nearest the top-left). */
export function orderQuad(pts: Pt[]): Quad {
  const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length, cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
  const sorted = [...pts].sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx)); // clockwise (y down)
  let start = 0;
  sorted.forEach((p, i) => { if (p.x + p.y < sorted[start]!.x + sorted[start]!.y) start = i; });
  return [0, 1, 2, 3].map((k) => sorted[(start + k) % 4]!) as Quad;
}

// ---------- perspective ----------

/** Solve A·x = b (n×n) by Gaussian elimination with partial pivoting. */
function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]!]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r]![c]!) > Math.abs(M[p]![c]!)) p = r;
    [M[c], M[p]] = [M[p]!, M[c]!];
    const piv = M[c]![c]!;
    if (Math.abs(piv) < 1e-12) throw new Error('Degenerate quad');
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r]![c]! / piv;
      for (let k = c; k <= n; k++) M[r]![k]! -= f * M[c]![k]!;
    }
  }
  return M.map((row, i) => row[n]! / row[i]!);
}

/** 3×3 homography (row-major, h8 = 1) mapping each `from` point onto the matching `to` point. */
export function homography(from: Quad, to: Quad): number[] {
  const A: number[][] = [], b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const { x: u, y: v } = from[i]!, { x, y } = to[i]!;
    A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]); b.push(x);
    A.push([0, 0, 0, u, v, 1, -u * y, -v * y]); b.push(y);
  }
  return [...solve(A, b), 1];
}

export function project(h: number[], x: number, y: number): Pt {
  const d = h[6]! * x + h[7]! * y + h[8]!;
  return { x: (h[0]! * x + h[1]! * y + h[2]!) / d, y: (h[3]! * x + h[4]! * y + h[5]!) / d };
}

/**
 * Output size for a flattened page: the longer of each pair of opposite sides, or A4 proportions
 * (orientation from the quad). Scaled down so the long side is at most `maxSide`.
 */
export function pageSize(q: Quad, shape: ScanShape, maxSide = 3200): { width: number; height: number } {
  let w = Math.max(dist(q[0], q[1]), dist(q[3], q[2])), h = Math.max(dist(q[0], q[3]), dist(q[1], q[2]));
  if (shape === 'a4') {
    const long = Math.max(w, h), short = long / Math.SQRT2;
    if (w >= h) h = short; else w = short;
  }
  const k = Math.min(1, maxSide / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) };
}

/** Flatten the area inside `quad` (pixels of `src`) into a width×height image (bilinear sampling). */
export function warpQuad(src: Pixels, quad: Quad, width: number, height: number): Uint8ClampedArray<ArrayBuffer> {
  const h = homography([{ x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: height }, { x: 0, y: height }], quad);
  const out = new Uint8ClampedArray(width * height * 4);
  const { data, width: sw, height: sh } = src;
  const maxX = sw - 1, maxY = sh - 1;
  for (let j = 0; j < height; j++) {
    const v = j + 0.5;
    const bx = h[1]! * v + h[2]!, by = h[4]! * v + h[5]!, bd = h[7]! * v + h[8]!;
    for (let i = 0, o = j * width * 4; i < width; i++, o += 4) {
      const u = i + 0.5, d = h[6]! * u + bd;
      const x = clamp((h[0]! * u + bx) / d - 0.5, 0, maxX), y = clamp((h[3]! * u + by) / d - 0.5, 0, maxY);
      const x0 = x | 0, y0 = y | 0, x1 = x0 < maxX ? x0 + 1 : x0, y1 = y0 < maxY ? y0 + 1 : y0;
      const fx = x - x0, fy = y - y0;
      const a = (y0 * sw + x0) * 4, b = (y0 * sw + x1) * 4, c = (y1 * sw + x0) * 4, e = (y1 * sw + x1) * 4;
      for (let k = 0; k < 4; k++) {
        const top = data[a + k]! + (data[b + k]! - data[a + k]!) * fx;
        const bot = data[c + k]! + (data[e + k]! - data[c + k]!) * fx;
        out[o + k] = top + (bot - top) * fy;
      }
    }
  }
  return out;
}

// ---------- paper detection ----------

export function toGray(data: Uint8ClampedArray, w: number, h: number): Uint8Array {
  const g = new Uint8Array(w * h);
  for (let i = 0, p = 0; i < g.length; i++, p += 4) g[i] = (data[p]! * 77 + data[p + 1]! * 150 + data[p + 2]! * 29) >> 8;
  return g;
}

/** Otsu's threshold: the gray level that best separates dark from bright. */
export function otsu(g: Uint8Array): number {
  const hist = new Array<number>(256).fill(0);
  for (const v of g) hist[v]!++;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i]!;
  let wB = 0, sumB = 0, best = 0, t = 127;
  for (let i = 0; i < 256; i++) {
    wB += hist[i]!;
    if (!wB) continue;
    const wF = g.length - wB;
    if (!wF) break;
    sumB += i * hist[i]!;
    const mB = sumB / wB, mF = (sum - sumB) / wF, between = wB * wF * (mB - mF) ** 2;
    if (between > best) { best = between; t = i; }
  }
  return t;
}

/**
 * Find a sheet of paper (bright, against a darker background) in a small grayscale image.
 * Returns its corners in that image's pixels, or null if there is no clear sheet.
 */
export function detectDocument(g: Uint8Array, w: number, h: number): Quad | null {
  const t = otsu(g);
  const label = new Int32Array(w * h).fill(-1);
  let best = -1, bestSize = 0;
  const stack: number[] = [];
  for (let s = 0; s < g.length; s++) {
    if (label[s] !== -1 || g[s]! <= t) continue;
    let size = 0;
    stack.push(s); label[s] = s;
    while (stack.length) {
      const p = stack.pop()!;
      size++;
      const x = p % w;
      for (const n of [p - w, p + w, x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1]) {
        if (n >= 0 && n < g.length && label[n] === -1 && g[n]! > t) { label[n] = s; stack.push(n); }
      }
    }
    if (size > bestSize) { bestSize = size; best = s; }
  }
  const total = w * h;
  if (best < 0 || bestSize < total * 0.12 || bestSize > total * 0.97) return null;

  // Extreme points along the diagonals (upright sheets) and along the axes (sheets turned ~45°).
  const ext = { s0: Infinity, s1: -Infinity, d0: Infinity, d1: -Infinity, x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
  const at: Record<keyof typeof ext, Pt> = { s0: { x: 0, y: 0 }, s1: { x: 0, y: 0 }, d0: { x: 0, y: 0 }, d1: { x: 0, y: 0 }, x0: { x: 0, y: 0 }, x1: { x: 0, y: 0 }, y0: { x: 0, y: 0 }, y1: { x: 0, y: 0 } };
  for (let p = 0; p < g.length; p++) {
    if (label[p] !== best) continue;
    const x = (p % w) + 0.5, y = Math.floor(p / w) + 0.5;
    const vals: [keyof typeof ext, number, boolean][] = [['s0', x + y, false], ['s1', x + y, true], ['d0', x - y, false], ['d1', x - y, true], ['x0', x, false], ['x1', x, true], ['y0', y, false], ['y1', y, true]];
    for (const [k, v, max] of vals) if (max ? v > ext[k] : v < ext[k]) { ext[k] = v; at[k] = { x, y }; }
  }
  const candidates = [orderQuad([at.s0, at.d1, at.s1, at.d0]), orderQuad([at.y0, at.x1, at.y1, at.x0])].filter(isConvex);
  if (!candidates.length) return null;
  const q = candidates.sort((a, b) => Math.abs(quadArea(b)) - Math.abs(quadArea(a)))[0]!;
  return Math.abs(quadArea(q)) >= total * 0.1 ? q : null;
}

// ---------- clean-up ----------

/**
 * Estimate the paper color across the page on a coarse grid: in each cell, the average of its brightest
 * pixels (text and lines are darker, so they drop out), then spread so cells full of ink take their
 * neighbours' paper color.
 */
function paperGrid(data: Uint8ClampedArray, w: number, h: number) {
  const cell = Math.max(8, Math.round(Math.max(w, h) / 40));
  const gw = Math.ceil(w / cell), gh = Math.ceil(h / cell);
  let grid = new Float32Array(gw * gh * 3);
  const hist = new Uint32Array(256);
  for (let gy = 0; gy < gh; gy++) {
    for (let gx = 0; gx < gw; gx++) {
      hist.fill(0);
      const x0 = gx * cell, y0 = gy * cell, x1 = Math.min(w, x0 + cell), y1 = Math.min(h, y0 + cell);
      for (let y = y0; y < y1; y++) for (let x = x0, p = (y * w + x0) * 4; x < x1; x++, p += 4) hist[(data[p]! * 77 + data[p + 1]! * 150 + data[p + 2]! * 29) >> 8]!++;
      const n = (x1 - x0) * (y1 - y0);
      let acc = 0, cut = 255;
      for (; cut > 0; cut--) { acc += hist[cut]!; if (acc >= n * 0.15) break; } // brightest 15%
      let r = 0, g = 0, b = 0, m = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0, p = (y * w + x0) * 4; x < x1; x++, p += 4) {
          if (((data[p]! * 77 + data[p + 1]! * 150 + data[p + 2]! * 29) >> 8) < cut) continue;
          r += data[p]!; g += data[p + 1]!; b += data[p + 2]!; m++;
        }
      }
      const o = (gy * gw + gx) * 3;
      grid[o] = r / m; grid[o + 1] = g / m; grid[o + 2] = b / m;
    }
  }
  // 3×3 max (fills cells covered by ink), then 3×3 mean (smooth).
  for (const op of ['max', 'mean'] as const) {
    const next = new Float32Array(grid.length);
    for (let gy = 0; gy < gh; gy++) {
      for (let gx = 0; gx < gw; gx++) {
        for (let k = 0; k < 3; k++) {
          let v = 0, n = 0;
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              const x = gx + dx, y = gy + dy;
              if (x < 0 || y < 0 || x >= gw || y >= gh) continue;
              const s = grid[(y * gw + x) * 3 + k]!;
              v = op === 'max' ? Math.max(v, s) : v + s;
              n++;
            }
          }
          next[(gy * gw + gx) * 3 + k] = op === 'max' ? v : v / n;
        }
      }
    }
    grid = next;
  }
  return { grid, gw, gh, cell };
}

/** Apply a scan filter in place. */
export function enhanceScan(data: Uint8ClampedArray, w: number, h: number, filter: ScanFilter): void {
  if (filter === 'original') return;
  const { grid, gw, gh, cell } = paperGrid(data, w, h);
  const LO = 30, HI = 225; // levels after flattening: paper → white, ink → near black
  for (let y = 0; y < h; y++) {
    const gyf = clamp((y + 0.5) / cell - 0.5, 0, gh - 1), gy0 = gyf | 0, gy1 = Math.min(gh - 1, gy0 + 1), fy = gyf - gy0;
    for (let x = 0, p = y * w * 4; x < w; x++, p += 4) {
      const gxf = clamp((x + 0.5) / cell - 0.5, 0, gw - 1), gx0 = gxf | 0, gx1 = Math.min(gw - 1, gx0 + 1), fx = gxf - gx0;
      const c: number[] = [0, 0, 0];
      for (let k = 0; k < 3; k++) {
        const a = grid[(gy0 * gw + gx0) * 3 + k]!, b = grid[(gy0 * gw + gx1) * 3 + k]!;
        const cc = grid[(gy1 * gw + gx0) * 3 + k]!, d = grid[(gy1 * gw + gx1) * 3 + k]!;
        const bg = Math.max(1, (a + (b - a) * fx) * (1 - fy) + (cc + (d - cc) * fx) * fy);
        c[k] = Math.min(255, (data[p + k]! * 255) / bg);
      }
      if (filter === 'bw') {
        const l = (c[0]! * 77 + c[1]! * 150 + c[2]! * 29) >> 8;
        data[p] = data[p + 1] = data[p + 2] = l < 175 ? 0 : 255;
        continue;
      }
      for (let k = 0; k < 3; k++) c[k] = clamp(((c[k]! - LO) * 255) / (HI - LO), 0, 255);
      if (filter === 'gray') {
        data[p] = data[p + 1] = data[p + 2] = (c[0]! * 77 + c[1]! * 150 + c[2]! * 29) >> 8;
      } else {
        data[p] = c[0]!; data[p + 1] = c[1]!; data[p + 2] = c[2]!;
      }
    }
  }
}
