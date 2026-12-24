import { describe, expect, it } from 'vitest';
import { checkIdPhoto, FACE_OVAL, FACE_PAIRS, faceLight, frameHead, ID_SPECS, poseFromMatrix, turnPoint, type HeadBox, type IdCheckInput, type IdSpecId } from '../src/core';

// A person in the middle of a 1000×1400 picture, framed automatically.
const head: HeadBox = { top: 300, chin: 700, cx: 500, width: 280, confident: true, eyes: 490 };
/** The body runs out of the picture along its bottom edge. */
const bottom = (y: number) => Array.from({ length: 61 }, (_, i) => ({ x: 200 + i * 10, y }));
const input = (id: IdSpecId, over: Partial<IdCheckInput> = {}): IdCheckInput => {
  const spec = ID_SPECS.find((s) => s.id === id)!;
  return {
    spec, head, rect: frameHead(head, spec), cuts: bottom(1400), outHeight: 400, bg: '#ffffff',
    face: { roll: 0, mouth: 0, look: { yaw: 0, pitch: 0, blink: 0.1, smile: 0 } }, ...over,
  };
};
const failed = (i: IdCheckInput) => checkIdPhoto(i).filter((c) => !c.ok).map((c) => c.id);
const shift = (i: IdCheckInput, dx: number, dy: number, zoom = 1) => ({ ...i, rect: { x: i.rect.x + dx, y: i.rect.y + dy, width: i.rect.width / zoom, height: i.rect.height / zoom } });

describe('ID photo checks', () => {
  it('pass for every size as framed automatically', () => {
    for (const s of ID_SPECS) expect(failed(input(s.id)), s.id).toEqual([]);
  });

  it('use the published ranges, and say when a range is only common practice', () => {
    const get = (id: IdSpecId, check: string) => checkIdPhoto(input(id)).find((c) => c.id === check);
    expect(get('cn-passport', 'head')).toMatchObject({ official: true, range: [28 / 48, 33 / 48] });
    expect(get('cn-passport', 'top')).toMatchObject({ official: true, range: [3 / 48, 5 / 48] });
    expect(get('us-2x2', 'eyes')!.range!.map((v) => Math.round(v * 100))).toEqual([56, 69]);
    expect(get('icao-35x45', 'head')).toMatchObject({ official: false });
    expect(get('cn-1in', 'head')).toMatchObject({ official: false });
    expect(get('cn-1in', 'eyes')).toBeUndefined();
  });

  it('notice bad framing', () => {
    const cn = input('cn-passport');
    expect(failed(shift(cn, 0, 0, 1.2))).toContain('head');
    expect(failed(shift(cn, 0, 60))).toEqual(['top']);
    expect(failed(shift(cn, 60, 0))).toEqual(['centre']);
    expect(failed(shift(input('us-2x2'), 0, -70))).toContain('eyes');
  });

  it('notice a tilted, turned, blinking or smiling face', () => {
    const face = (roll: number, mouth: number, look: object) => failed(input('cn-1in', { face: { roll, mouth, look: { yaw: 0, pitch: 0, blink: 0, smile: 0, ...look } } }));
    expect(face(-8, 0, {})).toEqual(['tilt']);
    expect(face(0, 0, { yaw: 20 })).toEqual(['pose']);
    expect(face(0, 0, { pitch: -20 })).toEqual(['pose']);
    expect(face(0, 0, { blink: 0.8 })).toEqual(['eyesOpen']);
    expect(face(0, 0, { smile: 0.9 })).toEqual(['expression']);
    expect(face(0, 0.07, {})).toEqual(['expression']);
  });

  it('notice a picture that ends inside the photo, low resolution and the wrong background', () => {
    expect(failed(input('cn-1in', { cuts: bottom(800) }))).toEqual(['whole']);
    expect(failed(input('cn-1in', { cuts: [{ x: 500, y: 300 }] }))).toContain('whole');
    // Cut off at the left side of the picture, and that side shows.
    const near = { ...head, cx: 150 };
    expect(failed(input('cn-1in', { head: near, rect: frameHead(near, ID_SPECS[0]!), cuts: [{ x: 0, y: 800 }] }))).toEqual(['whole']);
    expect(failed(input('cn-1in', { outHeight: 1200 }))).toEqual(['sharp']);
    expect(failed(input('cn-passport', { bg: '#438EDB' }))).toEqual(['bg']);
  });

  it('notice an empty corner after straightening', () => {
    const cuts = (y: number) => bottom(y).map((p) => turnPoint(p, { x: 500, y: 700 }, 15));
    expect(failed(input('cn-1in', { cuts: cuts(1400) }))).toEqual([]);
    expect(failed(input('cn-1in', { cuts: cuts(920) }))).toEqual(['whole']);
  });

  it('leave out what needs a face when there is none', () => {
    expect(checkIdPhoto(input('cn-1in', { face: undefined })).map((c) => c.id)).toEqual(['head', 'top', 'centre', 'whole', 'sharp']);
  });
});

describe('light on the face', () => {
  const S = 100;
  /** An oval face, 60×80, with its landmarks, and `shade(x)` as its gray value. */
  const lit = (shade: (x: number, y: number) => number, hair = 0) => {
    const lm = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5 }));
    FACE_OVAL.forEach((i, n) => { const a = (n / FACE_OVAL.length) * 2 * Math.PI; lm[i] = { x: 0.5 + 0.3 * Math.sin(a), y: 0.5 - 0.4 * Math.cos(a) }; });
    FACE_PAIRS.forEach(([a, b], n) => { const y = 0.3 + n * 0.06; lm[a] = { x: 0.35, y }; lm[b] = { x: 0.65, y }; });
    const data = new Uint8ClampedArray(S * S * 4).fill(255);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const face = ((x - 50) / 30) ** 2 + ((y - 50) / 40) ** 2 < 1;
      data.fill(face ? shade(x, y) : hair, (y * S + x) * 4, (y * S + x) * 4 + 3);
    }
    return faceLight(data, S, S, lm);
  };
  const problems = (light: ReturnType<typeof faceLight>) => checkIdPhoto(input('cn-1in', { face: { roll: 0, mouth: 0, light } })).filter((c) => !c.ok).map((c) => c.why ?? c.id);

  it('is fine when even, whatever the color of the skin and of what is around the face', () => {
    for (const skin of [80, 120, 200]) for (const hair of [0, 255]) expect(problems(lit(() => skin, hair)), `${skin}/${hair}`).toEqual([]);
  });
  it('notices a shadow on one side, by the same measure on light and dark skin', () => {
    const light = lit((x) => (x < 50 ? 200 : 120)), dark = lit((x) => (x < 50 ? 120 : 71));
    expect(light.side).toBeGreaterThan(1.4);
    expect(Math.abs(light.side - dark.side)).toBeLessThan(0.15);
    expect(problems(light)).toEqual(['even']);
    expect(problems(lit((x) => (x < 50 ? 170 : 200)))).toEqual([]);
    expect(lit((x) => (x < 50 ? 120 : 200)).side).toBeLessThan(-1.4);
  });
  it('is not misled by something covering one spot', () => {
    expect(problems(lit((x, y) => (x < 42 && y < 38 ? 10 : 180)))).toEqual([]);
  });
  it('notices a dark photo and a burnt-out face', () => {
    expect(problems(lit(() => 50))).toEqual(['dark']);
    expect(problems(lit((_, y) => (y < 40 ? 255 : 210)))).toEqual(['bright']);
  });
});

describe('straightening', () => {
  it('turns points clockwise, y pointing down', () => {
    const p = turnPoint({ x: 10, y: 0 }, { x: 0, y: 0 }, 90);
    expect(p.x).toBeCloseTo(0);
    expect(p.y).toBeCloseTo(10);
  });
});

describe('head pose', () => {
  it('reads the angles from the transformation matrix (column-major)', () => {
    const a = (20 * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
    expect(poseFromMatrix([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -50, 1])).toEqual({ yaw: 0, pitch: 0 });
    expect(poseFromMatrix([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, -50, 1]).yaw).toBeCloseTo(20);
    expect(poseFromMatrix([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, -50, 1]).pitch).toBeCloseTo(-20);
  });
});
