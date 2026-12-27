import { describe, expect, it } from 'vitest';
import { frameHint, guideFor, ID_SPECS, PREVIEW_ASPECT, previewCrop, type FaceState, type FrameHintInput } from '../src/core';

const spec = (id: string) => ID_SPECS.find((s) => s.id === id)!;
const guide = guideFor(spec('cn-1in'));
const good: FaceState = { roll: 0, mouth: 0, look: { yaw: 0, pitch: 0, blink: 0, smile: 0 }, light: { side: 0, high: 200, burnt: 0 } };
/** A head `size` times the guide's, moved by dx/dy (fractions of the preview) in the camera picture. */
const at = (size = 1, dx = 0, dy = 0, over: Partial<FrameHintInput> = {}): FrameHintInput => {
  const h = guide.headH * size, y = guide.headY + dy;
  return { head: { top: y - h / 2, chin: y + h / 2, cx: 0.5 + dx }, state: good, count: 1, mirrored: false, ...over };
};
const state = (s: Partial<FaceState>) => at(1, 0, 0, { state: { ...good, ...s } });

describe('live framing hints', () => {
  it('draw a guide of the photo shape inside the preview, for every size', () => {
    for (const s of ID_SPECS) {
      const g = guideFor(s);
      expect((g.w * PREVIEW_ASPECT) / g.h, s.id).toBeCloseTo(s.widthMm / s.heightMm);
      expect(g.w, s.id).toBeLessThanOrEqual(0.9201);
      expect(g.h, s.id).toBeLessThanOrEqual(0.8601);
    }
  });

  it('look at the part of the video the preview shows', () => {
    expect(previewCrop(1280, 720)).toEqual({ x: 370, y: 0, width: 540, height: 720 });
    expect(previewCrop(1080, 1920)).toEqual({ x: 0, y: 240, width: 1080, height: 1440 });
  });

  it('judge distance, also by the pixels the photo needs', () => {
    expect(frameHint(null, guide)).toBe('none');
    expect(frameHint(at(), guide)).toBe('ok');
    expect(frameHint(at(0.6), guide)).toBe('closer');
    expect(frameHint(at(1.3), guide)).toBe('back');
    expect(frameHint(at(0.85), guide)).toBe('ok');
    expect(frameHint(at(0.85, 0, 0, { minHead: guide.headH * 0.9 }), guide)).toBe('closer');
    // A poor webcam can't reach the resolution: the oval must stay a valid position.
    expect(frameHint(at(1, 0, 0, { minHead: guide.headH * 2 }), guide)).toBe('ok');
  });

  it('give directions as seen on the screen', () => {
    expect(frameHint(at(1, 0.2), guide)).toBe('left');
    expect(frameHint(at(1, 0.2, 0, { mirrored: true }), guide)).toBe('right');
    expect(frameHint(at(1, 0, 0.15), guide)).toBe('up');
    expect(frameHint(at(1, 0, -0.15), guide)).toBe('down');
  });

  it('then judge pose, company and light', () => {
    expect(frameHint(state({ look: { yaw: 20, pitch: 0, blink: 0, smile: 0 } }), guide)).toBe('turn');
    expect(frameHint(state({ roll: -9 }), guide)).toBe('tilt');
    expect(frameHint(at(1, 0, 0, { count: 2 }), guide)).toBe('many');
    expect(frameHint(state({ light: { side: 0, high: 40, burnt: 0 } }), guide)).toBe('dark');
    expect(frameHint(state({ light: { side: 0, high: 255, burnt: 0.3 } }), guide)).toBe('bright');
    expect(frameHint(state({ light: { side: -1.5, high: 200, burnt: 0 } }), guide)).toBe('side');
  });

  it('do not flicker at a limit', () => {
    expect(frameHint(state({ roll: 5.5 }), guide)).toBe('tilt');
    expect(frameHint(state({ roll: 5.5 }), guide, 'ok')).toBe('ok');
    expect(frameHint(state({ roll: 7 }), guide, 'ok')).toBe('tilt');
    expect(frameHint(at(1.2), guide, 'ok')).toBe('ok');
    expect(frameHint(at(1.3), guide, 'ok')).toBe('back');
  });
});
