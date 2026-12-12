import { describe, expect, it } from 'vitest';
import {
  detectDocument, enhanceScan, homography, insetQuad, isConvex, orderQuad, otsu, pageSize, project, quadArea, toGray, warpQuad, type Quad,
} from '../src/core';

/** w×h RGBA filled by fn(x, y) → gray level. */
function image(w: number, h: number, fn: (x: number, y: number) => number | [number, number, number]) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = fn(x + 0.5, y + 0.5), p = (y * w + x) * 4;
    const [r, g, b] = typeof v === 'number' ? [v, v, v] : v;
    data[p] = r; data[p + 1] = g; data[p + 2] = b; data[p + 3] = 255;
  }
  return { data, width: w, height: h };
}
/** Point-in-convex-quad (clockwise, y down). */
const inside = (q: Quad, x: number, y: number) => q.every((a, i) => {
  const b = q[(i + 1) % 4]!;
  return (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) >= 0;
});
const near = (a: { x: number; y: number }, b: { x: number; y: number }, tol: number) => Math.hypot(a.x - b.x, a.y - b.y) <= tol;

describe('scan geometry', () => {
  const quad: Quad = [{ x: 30, y: 20 }, { x: 170, y: 40 }, { x: 160, y: 190 }, { x: 20, y: 170 }];

  it('orders corners and checks convexity', () => {
    expect(orderQuad([quad[2], quad[0], quad[3], quad[1]])).toEqual(quad);
    expect(isConvex(quad)).toBe(true);
    expect(isConvex([quad[0], quad[2], quad[1], quad[3]])).toBe(false);
    expect(quadArea(insetQuad(100, 100, 0))).toBe(10000);
  });

  it('maps the corners of a rectangle onto the quad', () => {
    const rect: Quad = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 140 }, { x: 0, y: 140 }];
    const h = homography(rect, quad);
    rect.forEach((p, i) => expect(near(project(h, p.x, p.y), quad[i]!, 1e-6)).toBe(true));
  });

  it('sizes the page from the sides, or to A4 proportions', () => {
    const s = pageSize(quad, 'auto');
    expect(s.width).toBe(Math.round(Math.hypot(140, 20)));
    const a4 = pageSize(insetQuad(100, 200, 0), 'a4');
    expect(a4).toEqual({ width: Math.round(200 / Math.SQRT2), height: 200 });
    expect(Math.max(...Object.values(pageSize(insetQuad(9000, 6000, 0), 'auto')))).toBe(3200);
  });

  it('flattens a skewed sheet back into a rectangle', () => {
    // A tilted white sheet with a black square in its top-left quarter, on a dark table.
    const sheet: Quad = [{ x: 40, y: 30 }, { x: 260, y: 50 }, { x: 250, y: 280 }, { x: 30, y: 260 }];
    const toSheet = homography(sheet, [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]);
    const src = image(300, 300, (x, y) => {
      if (!inside(sheet, x, y)) return 40;
      const p = project(toSheet, x, y);
      return p.x > 0.1 && p.x < 0.4 && p.y > 0.1 && p.y < 0.4 ? 0 : 255;
    });
    const out = warpQuad(src, sheet, 100, 100);
    const at = (x: number, y: number) => out[(y * 100 + x) * 4]!;
    expect(at(25, 25)).toBeLessThan(30); // the black square, now axis-aligned
    expect(at(75, 25)).toBeGreaterThan(225);
    expect(at(25, 75)).toBeGreaterThan(225);
    expect(at(5, 5)).toBeGreaterThan(200); // inside the sheet, not the table
  });
});

describe('paper detection', () => {
  it('finds a bright sheet on a dark table', () => {
    const sheet: Quad = [{ x: 60, y: 30 }, { x: 200, y: 45 }, { x: 190, y: 230 }, { x: 45, y: 215 }];
    const img = image(256, 256, (x, y) => (inside(sheet, x, y) ? 230 : 70 + ((x * 7 + y * 3) % 20)));
    const q = detectDocument(toGray(img.data, 256, 256), 256, 256)!;
    expect(q).not.toBeNull();
    q.forEach((p, i) => expect(near(p, sheet[i]!, 3)).toBe(true));
  });

  it('finds a sheet turned 45°', () => {
    const sheet: Quad = [{ x: 128, y: 20 }, { x: 236, y: 128 }, { x: 128, y: 236 }, { x: 20, y: 128 }];
    const img = image(256, 256, (x, y) => (inside(sheet, x, y) ? 240 : 50));
    const q = detectDocument(toGray(img.data, 256, 256), 256, 256)!;
    sheet.forEach((p) => expect(q.some((c) => near(p, c, 3))).toBe(true)); // corner order is ambiguous for a diamond
    expect(isConvex(q)).toBe(true);
  });

  it('gives up without a clear sheet', () => {
    const flat = toGray(image(64, 64, () => 128).data, 64, 64);
    expect(detectDocument(flat, 64, 64)).toBeNull();
    const speck = toGray(image(64, 64, (x, y) => (x < 8 && y < 8 ? 255 : 30)).data, 64, 64);
    expect(detectDocument(speck, 64, 64)).toBeNull();
    expect(otsu(toGray(image(10, 1, (x) => (x < 5 ? 20 : 220)).data, 10, 1))).toBeGreaterThanOrEqual(20);
  });
});

describe('scan clean-up', () => {
  // Paper lit from the left (bright → dim) with dark text strokes.
  const page = () => image(200, 120, (x, y) => {
    const paper = 235 - x * 0.6; // 235 → 115 across the page: a shadow
    return y % 20 < 3 && x % 30 < 20 ? paper * 0.25 : paper;
  });

  it('turns shadowed paper white and keeps text dark', () => {
    const img = page();
    enhanceScan(img.data, 200, 120, 'enhance');
    const at = (x: number, y: number) => img.data[(y * 200 + x) * 4]!;
    expect(at(10, 10)).toBe(255); // bright side
    expect(at(190, 10)).toBeGreaterThan(245); // shadowed side is white too
    expect(at(5, 1)).toBeLessThan(60); // text (drawn at a quarter of the paper brightness)
    expect(at(185, 1)).toBeLessThan(60); // ink at a quarter of the shadowed paper's brightness
  });

  it('black & white and gray outputs', () => {
    const bw = page();
    enhanceScan(bw.data, 200, 120, 'bw');
    expect(new Set(bw.data.filter((_, i) => i % 4 === 0))).toEqual(new Set([0, 255]));
    const gray = image(4, 4, () => [250, 200, 120]);
    enhanceScan(gray.data, 4, 4, 'gray');
    expect(gray.data[0]).toBe(gray.data[1]);
    const orig = page(), copy = orig.data.slice();
    enhanceScan(orig.data, 200, 120, 'original');
    expect(orig.data).toEqual(copy);
  });
});
