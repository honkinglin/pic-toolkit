import { describe, expect, it } from 'vitest';
import { bleedTransparent, pasteTile, planTiles, tileTensor, upscaleInputScale, UPSCALE_MAX_OUT, UPSCALE_MAX_SIDE } from '../src/core/upscale';

describe('upscale size limits', () => {
  it('leaves normal images alone and shrinks ones whose result would be too big', () => {
    expect(upscaleInputScale(800, 600, 4)).toBe(1);
    expect(upscaleInputScale(2000, 2000, 2)).toBe(1);
    const k = upscaleInputScale(4000, 3000, 4);
    expect((4000 * k * 4) * (3000 * k * 4)).toBeLessThanOrEqual(UPSCALE_MAX_OUT + 1);
    expect(upscaleInputScale(8000, 100, 4) * 8000 * 4).toBeLessThanOrEqual(UPSCALE_MAX_SIDE);
  });
});

describe('tiles', () => {
  it('cover every pixel exactly once, evenly, and read within the image', () => {
    for (const [w, h, size] of [[500, 333, 192], [64, 40, 96], [1000, 1000, 96], [193, 7, 192]] as const) {
      const tiles = planTiles(w, h, size, 16);
      const seen = new Uint8Array(w * h);
      for (const t of tiles) {
        expect(t.w).toBeLessThanOrEqual(size);
        expect(t.rx).toBeGreaterThanOrEqual(0); expect(t.ry).toBeGreaterThanOrEqual(0);
        expect(t.rx + t.rw).toBeLessThanOrEqual(w); expect(t.ry + t.rh).toBeLessThanOrEqual(h);
        expect(t.rx % 8).toBe(0); expect(t.ry % 8).toBe(0);
        expect(t.x - t.rx).toBeLessThanOrEqual(16 + 7);
        if (t.x > 0) expect(t.x - t.rx).toBeGreaterThanOrEqual(16);
        for (let y = t.y; y < t.y + t.h; y++) for (let x = t.x; x < t.x + t.w; x++) seen[y * w + x]!++;
      }
      expect(seen.every((v) => v === 1)).toBe(true);
    }
    expect(planTiles(500, 100, 192, 16).map((t) => t.w)).toEqual([167, 166, 167]);
  });

  it('pads tensors to a multiple of 8 by repeating the edge', () => {
    const w = 5, h = 3, rgba = new Uint8ClampedArray(w * h * 4).map((_, i) => (i % 4 === 0 ? (i / 4) % w * 50 : 0));
    const [t] = planTiles(w, h, 192, 16);
    const x = tileTensor(rgba, w, t!);
    expect([x.w, x.h]).toEqual([8, 8]);
    expect(Array.from(x.data.slice(0, 8), (v) => Math.round(v * 255))).toEqual([0, 50, 100, 150, 200, 200, 200, 200]);
  });

  it('reassembles a tiled 2× result with no seams', () => {
    // A stand-in "model" (nearest-neighbour 2×) run tile by tile must equal it run on the whole image.
    const w = 70, h = 45, f = 2, ow = w * f;
    const rgba = new Uint8ClampedArray(w * h * 4).map((_, i) => (i * 37) % 251);
    const out = new Uint8ClampedArray(ow * h * f * 4);
    for (const t of planTiles(w, h, 24, 8)) {
      const x = tileTensor(rgba, w, t), tw = x.w * f, th = x.h * f, plane = x.w * x.h;
      const y = new Float32Array(3 * tw * th);
      for (let c = 0; c < 3; c++) for (let yy = 0; yy < th; yy++) for (let xx = 0; xx < tw; xx++)
        y[c * tw * th + yy * tw + xx] = x.data[c * plane + (yy >> 1) * x.w + (xx >> 1)]!;
      pasteTile(y, tw, th, t, f, out, ow);
    }
    for (let yy = 0; yy < h * f; yy++) for (let xx = 0; xx < ow; xx++) for (let c = 0; c < 3; c++)
      expect(out[(yy * ow + xx) * 4 + c]).toBe(rgba[((yy >> 1) * w + (xx >> 1)) * 4 + c]);
  });
});

describe('upscale input size', () => {
  it('rounded down, stays within the output cap', () => {
    for (const [w, h] of [[1280, 1600], [4000, 3000], [3001, 2999]] as const) for (const f of [2, 4] as const) {
      const k = upscaleInputScale(w, h, f);
      const iw = k < 1 ? Math.floor(w * k) : w, ih = k < 1 ? Math.floor(h * k) : h;
      expect(iw * f * ih * f).toBeLessThanOrEqual(UPSCALE_MAX_OUT);
    }
  });
});

describe('transparent pixels', () => {
  it('take their neighbours\' colour, keeping alpha 0', () => {
    // 6×1: red, transparent black ×4, blue.
    const px = [[255, 0, 0, 255], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 255, 255]];
    const rgba = new Uint8ClampedArray(px.flat());
    bleedTransparent(rgba, 6, 1);
    const out = Array.from({ length: 6 }, (_, i) => Array.from(rgba.slice(i * 4, i * 4 + 4)));
    expect(out).toEqual([[255, 0, 0, 255], [255, 0, 0, 0], [255, 0, 0, 0], [0, 0, 255, 0], [0, 0, 255, 0], [0, 0, 255, 255]]);
  });

  it('leaves opaque and fully transparent images alone', () => {
    const a = new Uint8ClampedArray([1, 2, 3, 255, 4, 5, 6, 255]), b = new Uint8ClampedArray(8);
    bleedTransparent(a, 2, 1); bleedTransparent(b, 2, 1);
    expect([...a]).toEqual([1, 2, 3, 255, 4, 5, 6, 255]); expect([...b]).toEqual(new Array(8).fill(0));
  });
});
