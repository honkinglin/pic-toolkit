import { describe, expect, it } from 'vitest';
import { chainOrder, findJoint, joinedParts, ProfileBuilder, subtitleParts, type RowProfile } from '../src/core/stitch';

const W = 200, H = 600;
const rand = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
type Px = Uint8ClampedArray;
const blank = (h: number, v = 250): Px => new Uint8ClampedArray(W * h * 4).fill(v);
const box = (p: Px, x: number, y: number, w: number, h: number, v: number) => {
  for (let j = Math.max(0, y); j < y + h; j++) for (let i = x; i < x + w; i++) p.fill(v, (j * W + i) * 4, (j * W + i) * 4 + 3);
};
/** A page of "text": lines of words with gaps, different everywhere. */
function page(h: number, seed = 1): Px {
  const p = blank(h), r = rand(seed);
  for (let y = 10; y < h - 12; y += 20 + Math.floor(r() * 3) * 7) {
    for (let x = 12, end = 60 + r() * 120; x < end; ) { const w = 4 + Math.floor(r() * 18); box(p, x, y, w, 9, 40); x += w + 4; }
  }
  return p;
}
interface Shot { bars?: boolean; clock?: number; button?: boolean; noise?: number }
/** What a screen shows of the page at `at`, with fixed bars, a floating button and compression noise. */
function shot(src: Px, at: number, o: Shot = {}): RowProfile {
  const p = blank(H);
  p.set(src.subarray(at * W * 4, (at + H) * W * 4));
  if (o.bars) {
    box(p, 0, 0, W, 50, 225); box(p, 20, 10, 30 + (o.clock ?? 0) * 3, 8, 30); box(p, 70, 28, 60, 12, 30); box(p, 0, 49, W, 1, 120);
    box(p, 0, H - 40, W, 40, 225); for (let i = 0; i < 4; i++) box(p, 20 + i * 45, H - 28, 20, 14, 90);
  }
  if (o.button) box(p, 150, H - 90, 34, 34, 100);
  if (o.noise) { const r = rand(at + 7); for (let i = 0; i < p.length; i++) p[i] = p[i]! + (r() - 0.5) * 2 * o.noise; }
  const b = new ProfileBuilder(W, H);
  for (let y = 0; y < H; y += 256) b.add(p.subarray(y * W * 4, Math.min(H, y + 256) * W * 4), y); // in strips
  return b.done();
}

describe('findJoint', () => {
  const src = page(3000);
  for (const d of [1, 7, 150, 333, 480]) it(`finds a scroll of ${d} rows to the row`, () => {
    const j = findJoint(shot(src, 200), shot(src, 200 + d));
    expect(j.found).toBe(true);
    expect(j.end - j.start).toBe(d);
  });
  it('with fixed bars, a clock that moved on, a floating button and noise', () => {
    for (const d of [90, 260, 350]) {
      const j = findJoint(shot(src, 300, { bars: true, button: true, noise: 2 }), shot(src, 300 + d, { bars: true, clock: 1, button: true, noise: 2 }));
      expect(j.found).toBe(true);
      expect(j.end - j.start).toBe(d);
      // Neither the bars nor the button end up in the middle of the result.
      expect(j.end).toBeLessThanOrEqual(H - 40);
      expect(j.start).toBeGreaterThanOrEqual(50);
    }
  });
  it('the bars alone are no overlap; without one they are still shown once', () => {
    const j = findJoint(shot(src, 0, { bars: true }), shot(page(3000, 99), 900, { bars: true }));
    expect(j.found).toBe(false);
    expect(j.end).toBeGreaterThanOrEqual(H - 50); expect(j.end).toBeLessThan(H - 25);
    expect(j.start).toBeGreaterThanOrEqual(38); expect(j.start).toBeLessThanOrEqual(56);
  });
  it('different pages and the wrong order are no overlap', () => {
    for (let s = 2; s < 12; s++) expect(findJoint(shot(src, s * 90), shot(page(3000, s), s * 70)).found).toBe(false);
    expect(findJoint(shot(src, 700), shot(src, 400)).found).toBe(false);
  });
  it('plain pictures and the same one twice', () => {
    expect(findJoint(shot(blank(H), 0), shot(blank(H), 0)).found).toBe(false);
    const j = findJoint(shot(src, 50), shot(src, 50));
    expect(joinedParts([H, H], [j])).toEqual([{ top: 0, bottom: H }, { top: H, bottom: H }]);
  });
  it('a chain puts mixed-up screenshots in order', () => {
    const at = [900, 0, 600, 300], shots = at.map((y) => shot(src, y, { bars: true }));
    expect(chainOrder(4, (i, j) => findJoint(shots[i]!, shots[j]!).score)).toEqual([1, 3, 2, 0]);
  });
});

it('chainOrder: null when a picture is on its own, never a circle', () => {
  expect(chainOrder(3, (i, j) => (i === 0 && j === 1 ? 5 : 0))).toBeNull();
  expect(chainOrder(3, (i, j) => (j === (i + 1) % 3 ? 5 - i : 0))).toEqual([0, 1, 2]);
});

it('parts: joints and subtitles', () => {
  expect(joinedParts([600, 600, 500], [{ end: 400, start: 100 }, { end: 300, start: 20 }])).toEqual([{ top: 0, bottom: 400 }, { top: 100, bottom: 300 }, { top: 20, bottom: 500 }]);
  expect(joinedParts([600, 600], [{ end: 700, start: -5 }])).toEqual([{ top: 0, bottom: 600 }, { top: 0, bottom: 600 }]);
  expect(subtitleParts([1000, 1000], 0.2, 0.1)).toEqual([{ top: 0, bottom: 900 }, { top: 700, bottom: 900 }]);
});
