import { describe, expect, it } from 'vitest';
import { applyTone, autoLevels, FILTER_IDS, NEUTRAL, TONE_KEYS, toneMin, type Tone, type ToneSpec } from '../src/core/tone';

const pic = (px: number[][], width = px.length) => ({ data: new Uint8ClampedArray(px.flatMap(([r, g, b, a = 255]) => [r!, g!, b!, a])), width, height: px.length / width });
const spec = (tone: Partial<Tone> = {}, rest: Partial<ToneSpec> = {}): ToneSpec => ({ filter: 'none', strength: 100, auto: false, tone: { ...NEUTRAL, ...tone }, ...rest });
const run = (px: number[][], s: ToneSpec, width?: number) => { const p = pic(px, width); applyTone(p, s); return Array.from({ length: px.length }, (_, i) => [...p.data.slice(i * 4, i * 4 + 3)]); };
const grays = Array.from({ length: 256 }, (_, v) => [v, v, v]);
const colors = [[200, 30, 40], [20, 180, 90], [40, 60, 220], [240, 200, 170], [0, 0, 0], [255, 255, 255]];

describe('color adjustments', () => {
  it('change nothing at zero, and one value through the tables stays exact', () => {
    expect(run([...grays, ...colors], spec())).toEqual([...grays, ...colors]);
    expect(run([...grays, ...colors], spec({}, { filter: 'noir', strength: 0 }))).toEqual([...grays, ...colors]);
    // The only change is in the corner: the rest went through every table.
    const center = run(Array.from({ length: 25 }, (_, i) => [i * 10, 255 - i * 10, 77]), spec({ vignette: 1 }), 5)[12];
    expect(center).toEqual([120, 135, 77]);
  });

  it('never make a lighter gray darker than a darker one, at either end of any slider and in every filter', () => {
    const rising = (s: ToneSpec, name: string) => {
      const out = run(grays, { ...s, tone: { ...s.tone, vignette: 0 } }, 1); // one column: no corners wanted here
      for (let c = 0; c < 3; c++) for (let v = 1; v < 256; v++) expect(out[v]![c]! - out[v - 1]![c]!, `${name} at ${v}`).toBeGreaterThanOrEqual(0);
    };
    for (const k of TONE_KEYS) if (k !== 'vignette') for (const v of [toneMin(k), 100]) rising(spec({ [k]: v }), `${k} ${v}`);
    for (const filter of FILTER_IDS) if (!['cinema', 'vintage', 'noir'].includes(filter)) rising(spec({}, { filter }), filter); // those darken the corners
  });

  it('do what their names say', () => {
    const [gray] = run([[128, 128, 128]], spec({ brightness: 50 }));
    expect(gray![0]).toBeGreaterThan(150);
    const [dark, light] = run([[60, 60, 60], [200, 200, 200]], spec({ contrast: 60 }));
    expect(dark![0]).toBeLessThan(55); expect(light![0]).toBeGreaterThan(205);
    const [s1, s2] = run([[50, 50, 50], [230, 230, 230]], spec({ shadows: 80 }));
    expect(s1![0]! - 50).toBeGreaterThan(3 * (s2![0]! - 230));
    const [warm] = run([[150, 150, 150]], spec({ warmth: 60 }));
    expect(warm![0]).toBeGreaterThan(160); expect(warm![2]).toBeLessThan(140);
    const [mono] = run([[200, 30, 40]], spec({ saturation: -100 }));
    expect(Math.max(...mono!) - Math.min(...mono!)).toBeLessThanOrEqual(1);
    const corner = run(Array.from({ length: 81 }, () => [200, 200, 200]), spec({ vignette: 100 }), 9);
    expect(corner[40]).toEqual([200, 200, 200]); expect(corner[0]![0]).toBeLessThan(80);
  });

  it('black and white filters leave no color, and half the strength is half the way', () => {
    for (const filter of ['mono', 'noir'] as const) for (const p of run(colors, spec({}, { filter }))) expect(Math.max(...p) - Math.min(...p), filter).toBeLessThanOrEqual(1);
    const [full] = run([[200, 30, 40]], spec({}, { filter: 'mono' })), [half] = run([[200, 30, 40]], spec({}, { filter: 'mono', strength: 50 }));
    expect(half![0]).toBeCloseTo((200 + full![0]!) / 2, -1);
  });

  it('sepia is brown, from the shadows to the highlights', () => {
    for (const [r, g, b] of run([...colors.slice(0, 4), [60, 60, 60], [210, 210, 210]], spec({}, { filter: 'sepia' }))) {
      expect(r!).toBeGreaterThan(g!); expect(g!).toBeGreaterThan(b!);
    }
  });

  it('keep transparency', () => {
    const p = pic([[10, 20, 30, 0], [10, 20, 30, 128]]);
    applyTone(p, spec({}, { filter: 'sepia' }));
    expect([p.data[0], p.data[3], p.data[7]]).toEqual([10, 0, 128]);
  });
});

describe('automatic levels', () => {
  it('stretch a dull picture and leave a full one nearly alone', () => {
    const dull = Array.from({ length: 1000 }, (_, i) => Array(3).fill(80 + (i % 80)) as number[]);
    const out = run(dull, spec({}, { auto: true })).map((p) => p[0]!);
    expect(Math.max(...out) - Math.min(...out)).toBeGreaterThan(125);
    const full = Array.from({ length: 2560 }, (_, i) => Array(3).fill(i % 256) as number[]);
    run(full, spec({}, { auto: true })).forEach((p, i) => expect(Math.abs(p[0]! - full[i]![0]!)).toBeLessThan(12));
  });
  it('cope with one color and with nothing visible', () => {
    for (const px of [[[0, 0, 0]], [[255, 255, 255]], [[90, 90, 90]], [[9, 9, 9, 0]]]) {
      const l = autoLevels(pic(px).data);
      expect(l.hi).toBeGreaterThan(l.lo); expect(Number.isFinite(l.gamma)).toBe(true);
    }
  });
});
