import { describe, expect, it } from 'vitest';
import { cleanEdges } from '../src/core/fringe';

type Rgb = [number, number, number];
const W = 120, H = 60;

/** Subject on the left, background on the right, with a soft edge `soft` px wide; `given` is the model's alpha (default: the true one). */
function edge(subject: Rgb, back: Rgb, truth: (x: number, y: number) => number, given = truth) {
  const d = new Uint8ClampedArray(W * H * 4);
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i += 4) {
    const a = truth(x, y);
    for (let c = 0; c < 3; c++) d[i + c] = a * subject[c]! + (1 - a) * back[c]!;
    d[i + 3] = given(x, y) * 255;
  }
  return d;
}
const clamp = (v: number) => Math.min(1, Math.max(0, v));
const ramp = (x: number) => clamp((70 - x) / 20); // solid up to 50, empty from 70
const at = (d: Uint8ClampedArray, x: number, y = 30) => [...d.subarray((y * W + x) * 4, (y * W + x) * 4 + 4)];

describe('cut-out edges', () => {
  const HAIR: Rgb = [40, 28, 22], GREEN: Rgb = [70, 170, 85];

  it('gives soft pixels the color of the subject, not of the old background', () => {
    const d = edge(HAIR, GREEN, ramp), before = d.slice();
    cleanEdges(d, W, H);
    for (const x of [54, 58, 62, 66]) {
      // More than half of the green is gone even in the faintest pixels; the alpha was right and stays.
      expect(at(d, x)[1]! - HAIR[1]).toBeLessThan((at(before, x)[1]! - HAIR[1]) * 0.45);
      expect(Math.abs(at(d, x)[3]! - ramp(x) * 255)).toBeLessThan(6);
    }
  });

  it('leaves solid and empty pixels alone', () => {
    const d = edge(HAIR, GREEN, ramp), before = d.slice();
    cleanEdges(d, W, H);
    for (let i = 0; i < d.length; i += 4) if (before[i + 3] === 0 || before[i + 3] === 255) expect(d.subarray(i, i + 4)).toEqual(before.subarray(i, i + 4));
    const solid = edge(HAIR, GREEN, () => 1), copy = solid.slice();
    cleanEdges(solid, W, H);
    expect(solid).toEqual(copy);
  });

  it('finds single hairs where the model saw a haze', () => {
    // Hairs every 6 px in a zone the model marks as half transparent throughout.
    const truth = (x: number) => (x < 50 ? 1 : x < 80 && x % 6 < 2 ? 1 : 0);
    const d = edge(HAIR, [240, 240, 240], truth, (x) => (x < 50 ? 1 : x < 80 ? 0.5 : 0));
    cleanEdges(d, W, H);
    // Next to the solid hair, where the colors are certain: a hair at 54–55, a gap at 56–59.
    expect(at(d, 54)[3]).toBeGreaterThan(190);
    expect(at(d, 56)[3]).toBeLessThan(100);
  });

  it('makes no holes in clothes that look like the background', () => {
    const WHITE: Rgb = [238, 238, 238];
    const given = (x: number) => (x < 50 ? 0.96 : ramp(x));
    const d = edge(WHITE, [244, 244, 244], ramp, given);
    cleanEdges(d, W, H);
    expect(at(d, 25)[3]).toBeGreaterThan(235);
    expect(Math.abs(at(d, 60)[3]! - 127)).toBeLessThan(8);
  });

  it('gives the same result in strips', () => {
    const wavy = (x: number, y: number) => clamp((60 + 10 * Math.sin(y / 5) - x) / 15);
    const whole = edge(HAIR, GREEN, wavy), strips = whole.slice();
    cleanEdges(whole, W, H, H);
    cleanEdges(strips, W, H, 7);
    let worst = 0;
    whole.forEach((v, i) => { worst = Math.max(worst, Math.abs(v - strips[i]!)); });
    expect(worst).toBeLessThanOrEqual(1);
  });
});
