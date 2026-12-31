/**
 * Long screenshots: finds where one screenshot continues in the next, so the part they share is kept once.
 * Works on row profiles (each row as a few brightness averages), never on whole pictures. No DOM.
 *
 * Bars that stay put while the page scrolls (status bar, navigation, tab bar) need no special handling in a
 * joint: the cut goes through the middle of what both pictures show, away from the edges they sit on.
 */
const BINS = 64;
/** Left and right edge left out: scroll bars. */
const EDGE = 0.03;
/** Rows this far apart are compared to tell text and edges from plain background. */
const LOOK = 3;

export interface RowProfile {
  height: number;
  /** BINS brightness averages per row. */
  rows: Uint8Array;
  /** How much each row differs from the ones just above, 0 = plain: only rows that do can prove a match. */
  detail: Float32Array;
}

/** Collects a picture's rows strip by strip, so the whole picture never has to be in one canvas. */
export class ProfileBuilder {
  private rows: Uint8Array;
  constructor(private width: number, private height: number) { this.rows = new Uint8Array(height * BINS); }

  /** `data`: RGBA rows of the full width, starting at row `y`. */
  add(data: Uint8ClampedArray, y: number): void {
    const { width: w, rows } = this;
    const x0 = Math.floor(w * EDGE), span = w - 2 * x0;
    const n = Math.min(this.height - y, Math.floor(data.length / 4 / w));
    for (let r = 0; r < n; r++) for (let b = 0; b < BINS; b++) {
      const from = x0 + Math.floor((b * span) / BINS), to = Math.max(from + 1, x0 + Math.floor(((b + 1) * span) / BINS));
      let sum = 0;
      for (let x = from, i = (r * w + from) * 4; x < to; x++, i += 4) sum += data[i]! * 77 + data[i + 1]! * 150 + data[i + 2]! * 29;
      rows[(y + r) * BINS + b] = Math.round(sum / (to - from) / 256);
    }
  }

  done(): RowProfile {
    const { rows, height } = this;
    const detail = new Float32Array(height);
    for (let y = LOOK; y < height; y++) detail[y] = rowDiff(rows, y, rows, y - LOOK, Infinity);
    return { height, rows, detail };
  }
}

/** Mean difference of two rows; stops early (and returns more than `max`) once it is over. */
function rowDiff(a: Uint8Array, ya: number, b: Uint8Array, yb: number, max: number): number {
  const stop = max * BINS;
  let s = 0;
  for (let i = 0, p = ya * BINS, q = yb * BINS; i < BINS; i++, p++, q++) {
    s += Math.abs(a[p]! - b[q]!);
    if (s > stop) return max + 1;
  }
  return s / BINS;
}

const DETAILED = 2;
/** Rows match within compression noise, a little more where there is much going on. */
const same = (a: RowProfile, ya: number, b: RowProfile, yb: number) => {
  const max = 1.6 + 0.2 * Math.min(a.detail[ya]!, b.detail[yb]!);
  return rowDiff(a.rows, ya, b.rows, yb, max) <= max;
};
const detailed = (a: RowProfile, ya: number, b: RowProfile, yb: number) => a.detail[ya]! > DETAILED || b.detail[yb]! > DETAILED;

/** Rows at the top and bottom that both pictures show in the same place. */
export function fixedBars(a: RowProfile, b: RowProfile): Bars {
  const h = Math.min(a.height, b.height), most = Math.floor(h * 0.3), gap = Math.max(4, Math.round(h * 0.02));
  const bar = (row: (i: number) => [number, number]) => {
    let size = 0, off = 0, hit = 0, miss = 0;
    for (let i = 0; i < most; i++) {
      const [ya, yb] = row(i);
      if (!same(a, ya, b, yb)) { miss++; if (++off > gap) break; } // a clock that moved on is no reason to stop
      else if (detailed(a, ya, b, yb)) { hit++; off = 0; if (hit > miss * 3) size = i + 1; } // plain rows match anywhere
    }
    return size;
  };
  return { header: bar((i) => [i, i]), footer: bar((i) => [a.height - 1 - i, b.height - 1 - i]) };
}

/** How two pictures join: the upper one is shown down to row `end`, the lower one from row `start` on. */
export interface Joint {
  end: number;
  start: number;
  /** An overlap was found. */
  found: boolean;
  /** How sure: matching rows with detail, less for rows that don't match. */
  score: number;
}

/** Fewest rows with detail that prove an overlap. */
const MIN_ROWS = 16;
/** Share of the rows with detail that has to match. The rest may be floating buttons, videos, ads. */
const MIN_SHARE = 0.6;

/** Compare with the lower picture placed `shift` rows down. Only every `step`th row counts. */
function compareAt(a: RowProfile, b: RowProfile, shift: number, header: number, footer: number, step: number) {
  let hit = 0, miss = 0;
  for (let y = shift + header; y < a.height - footer; y += step) {
    const yb = y - shift;
    if (!detailed(a, y, b, yb)) continue;
    if (same(a, y, b, yb)) hit++; else miss++;
  }
  const share = hit / Math.max(1, hit + miss);
  return { hit, share, score: hit * share ** 6 };
}

/** Find where picture `b` continues picture `a`. Without an overlap: one below the other, repeated bars left out. */
export function findJoint(a: RowProfile, b: RowProfile): Joint {
  const bars = fixedBars(a, b);
  // The same picture twice.
  if (a.height === b.height) {
    const all = compareAt(a, b, 0, 0, 0, 1);
    if (all.hit >= MIN_ROWS && all.share > 0.98) return { end: a.height, start: a.height, found: true, score: all.score };
  }
  // Pages with regular lines can look as if they had bars: when nothing fits between them, the whole height counts.
  const found = findShift(a, b, bars) ?? findShift(a, b, { header: 0, footer: 0 });
  if (!found) return { end: a.height - bars.footer, start: bars.header, found: false, score: 0 };
  const end = cutRow(a, b, found);
  return { end, start: end - found.shift, found: true, score: found.score };
}

interface Bars { header: number; footer: number }

function findShift(a: RowProfile, b: RowProfile, { header, footer }: Bars): (Bars & { shift: number; score: number }) | undefined {
  // The lower picture must reach at least as far down as the upper one.
  const from = Math.max(1, a.height - b.height), to = a.height - footer - header - MIN_ROWS;
  // Every shift on some of the rows, then the best ones on all of them.
  const step = 4;
  const rough: { shift: number; score: number }[] = [];
  for (let shift = from; shift <= to; shift++) {
    const r = compareAt(a, b, shift, header, footer, step);
    if (r.hit >= MIN_ROWS / step / 2 && r.share >= MIN_SHARE * 0.8) rough.push({ shift, score: r.score });
  }
  rough.sort((x, y) => y.score - x.score);
  let best: { shift: number; score: number } | undefined;
  for (const { shift } of rough.slice(0, 40)) {
    const r = compareAt(a, b, shift, header, footer, 1);
    if (r.hit >= MIN_ROWS && r.share >= MIN_SHARE && r.score > (best?.score ?? 0)) best = { shift, score: r.score };
  }
  return best && { ...best, header, footer };
}

/** The row to change over at: in the middle of the longest stretch that matches, on a plain row if one is near. */
function cutRow(a: RowProfile, b: RowProfile, { shift, header, footer }: Bars & { shift: number }): number {
  const lo = shift + header, hi = a.height - footer;
  let from = lo, bestFrom = lo, bestTo = lo;
  for (let y = lo; y <= hi; y++) {
    if (y < hi && same(a, y, b, y - shift)) continue;
    if (y - from > bestTo - bestFrom) { bestFrom = from; bestTo = y; }
    from = y + 1;
  }
  const mid = Math.round((bestFrom + bestTo) / 2);
  for (let i = 0; i < (bestTo - bestFrom) / 4; i++) {
    for (const y of [mid - i, mid + i]) if (!detailed(a, y, b, y - shift)) return y;
  }
  return mid;
}

/**
 * The order in which the pictures continue each other, or null if they don't form one chain.
 * `score(i, j)`: how well j continues i, 0 = not at all.
 */
export function chainOrder(n: number, score: (i: number, j: number) => number): number[] | null {
  const edges: [number, number, number][] = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (i !== j) { const s = score(i, j); if (s > 0) edges.push([s, i, j]); }
  edges.sort((x, y) => y[0] - x[0]);
  const next = new Map<number, number>(), prev = new Map<number, number>();
  for (const [, i, j] of edges) {
    if (next.has(i) || prev.has(j)) continue;
    let end = j;
    while (next.has(end)) end = next.get(end)!;
    if (end === i) continue; // would close a circle
    next.set(i, j); prev.set(j, i);
  }
  if (next.size !== n - 1) return null;
  let at = [...Array(n).keys()].find((i) => !prev.has(i))!;
  const order = [at];
  while (next.has(at)) order.push((at = next.get(at)!));
  return order;
}

/** Rows `top`–`bottom` of one picture, in the result one after the other. */
export interface Part { top: number; bottom: number }

/** What is shown of each picture; `joints[i]` is between picture i and i + 1. */
export function joinedParts(heights: number[], joints: Pick<Joint, 'end' | 'start'>[]): Part[] {
  return heights.map((h, i) => {
    const top = Math.min(h, Math.max(0, Math.round(joints[i - 1]?.start ?? 0)));
    return { top, bottom: Math.min(h, Math.max(top, Math.round(joints[i]?.end ?? h))) };
  });
}

/** Film stills: the first one whole, of the others only the strip with the subtitle. Shares of the height. */
export function subtitleParts(heights: number[], strip: number, below: number): Part[] {
  return heights.map((h, i) => {
    const bottom = Math.round(h * (1 - below));
    return { top: i ? Math.max(0, Math.round(bottom - h * strip)) : 0, bottom };
  });
}
