import { describe, expect, it } from 'vitest';
import { compareBox } from '../src/core';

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
