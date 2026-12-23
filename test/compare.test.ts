import { describe, expect, it } from 'vitest';
import { compareBox, paintDelta, pixelDelta } from '../src/core';

const s = (width: number, height: number) => ({ width, height });

describe('comparing two pictures', () => {
  it('uses the size of the more detailed one', () => {
    expect(compareBox(s(800, 600), s(400, 300))).toEqual({ width: 800, height: 600, sameShape: true });
    expect(compareBox(s(400, 300), s(1600, 1200))).toEqual({ width: 1600, height: 1200, sameShape: true });
  });

  it('allows for rounding, but notices different proportions', () => {
    expect(compareBox(s(1001, 667), s(100, 67)).sameShape).toBe(true);
    expect(compareBox(s(4000, 3000), s(1999, 1500)).sameShape).toBe(true);
    expect(compareBox(s(800, 600), s(600, 600))).toEqual({ width: 800, height: 600, sameShape: false });
    expect(compareBox(s(100, 100), s(300, 200))).toEqual({ width: 200, height: 200, sameShape: false });
  });

  it('copes with a picture that has no size of its own', () => {
    expect(compareBox(s(0, 0), s(300, 200))).toEqual({ width: 300, height: 200, sameShape: true });
    expect(compareBox(s(300, 200), s(0, 0))).toEqual({ width: 300, height: 200, sameShape: true });
  });
});

describe('marking differences', () => {
  it('takes the largest difference of any channel, and ignores hidden colors', () => {
    const a = [10, 20, 30, 255, 255, 0, 0, 0, 0, 0, 0, 255, 200, 200, 200, 255];
    const b = [10, 25, 50, 255, 0, 255, 0, 0, 0, 0, 0, 0, 200, 200, 200, 255];
    expect([...pixelDelta(a, b)]).toEqual([20, 0, 255, 0]);
  });

  it('marks what is above the level and counts it', () => {
    const base = [100, 100, 100, 255, 100, 100, 100, 255, 0, 0, 0, 0], out = new Uint8ClampedArray(12);
    expect(paintDelta(base, Uint8Array.of(8, 9, 0), 8, out)).toBe(1);
    expect(out[0]).toBe(out[1]); // gray
    expect(out[4]! - out[5]!).toBeGreaterThan(80); // red
    expect([...out.slice(8)]).toEqual([255, 255, 255, 255]); // transparent: white
    expect(paintDelta(base, Uint8Array.of(8, 9, 0), 0, out)).toBe(2);
  });
});
