import { describe, expect, it } from 'vitest';
import { checkIdPhoto, frameHead, ID_SPECS, poseFromMatrix, turnPoint, type HeadBox, type IdCheckInput, type IdSpecId } from '../src/core';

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
