import { describe, expect, it } from 'vitest';
import { CENTERED, COLLAGE_MAX, collageLayout, collageTemplates, coverCrop, moveDivider, panView } from '../src/core/collage';

const FRAME = { width: 1000, height: 1200, gap: 20, margin: 30 };

describe('collage templates', () => {
  it('place every photo inside the margin, at least one gap apart, with no space left over', () => {
    for (let n = 1; n <= COLLAGE_MAX; n++) {
      const list = collageTemplates(n);
      expect(list.length).toBeGreaterThan(0);
      expect(new Set(list.map((t) => JSON.stringify(t))).size, `${n}: all different`).toBe(list.length);
      for (const [k, t] of list.entries()) {
        const { cells } = collageLayout(t, FRAME), name = `${n} photos, template ${k + 1}`;
        expect(cells.length, name).toBe(n);
        cells.forEach((a, i) => {
          expect(a.x, name).toBeGreaterThanOrEqual(30 - 1e-6); expect(a.y, name).toBeGreaterThanOrEqual(30 - 1e-6);
          expect(a.x + a.w, name).toBeLessThanOrEqual(970 + 1e-6); expect(a.y + a.h, name).toBeLessThanOrEqual(1170 + 1e-6);
          expect(Math.min(a.w, a.h), name).toBeGreaterThan(80);
          for (const b of cells.slice(i + 1)) {
            const apart = Math.max(b.x - a.x - a.w, a.x - b.x - b.w, b.y - a.y - a.h, a.y - b.y - b.h);
            expect(apart, name).toBeGreaterThanOrEqual(20 - 1e-6);
          }
        });
        const full = collageLayout(t, { ...FRAME, gap: 0, margin: 0 }).cells.reduce((s, c) => s + c.w * c.h, 0);
        expect(full, name).toBeCloseTo(1000 * 1200, 3);
      }
    }
  });

  it('nine photos start as three rows of three equal cells', () => {
    const { cells } = collageLayout(collageTemplates(9)[0]!, { width: 940, height: 940, gap: 20, margin: 0 });
    expect(cells.map((c) => [c.x, c.y, c.w, c.h].map(Math.round))).toEqual([0, 320, 640].flatMap((y) => [0, 320, 640].map((x) => [x, y, 300, 300])));
  });

  it('move one line at a time, and never close a cell', () => {
    const t = collageTemplates(4)[0]!, before = collageLayout(t, FRAME);
    const d = before.dividers.find((x) => x.dir === 'row' && x.path[0] === 1)!; // between the two lower photos
    expect(d.at).toBe(0.5);
    const after = collageLayout(moveDivider(t, d.path, d.index, 0.75), FRAME);
    expect(after.cells.slice(0, 2)).toEqual(before.cells.slice(0, 2));
    expect(after.cells[2]!.w).toBeCloseTo((940 - 20) * 0.75);
    expect(after.cells[3]!.w).toBeCloseTo((940 - 20) * 0.25);
    const shut = collageLayout(moveDivider(t, d.path, d.index, -3), FRAME);
    expect(shut.cells[2]!.w).toBeGreaterThan(100);
  });

  it('huge gaps and margins leave room for the photos', () => {
    for (const c of collageLayout(collageTemplates(20)[0]!, { width: 100, height: 100, gap: 999, margin: 999 }).cells) expect(Math.min(c.w, c.h)).toBeGreaterThan(0);
  });
});

describe('a photo in its cell', () => {
  const cell = { w: 300, h: 300 };
  it('fills it without distortion, centered at first', () => {
    expect(coverCrop(600, 400, cell)).toEqual({ x: 100, y: 0, w: 400, h: 400 });
    expect(coverCrop(600, 400, cell, { zoom: 2, x: 0, y: 1 })).toEqual({ x: 0, y: 200, w: 200, h: 200 });
  });
  it('follows the finger and stops at its edges', () => {
    const v = panView(600, 400, cell, CENTERED, 30, 50); // 0.75 on screen per photo pixel
    expect(coverCrop(600, 400, cell, v).x).toBeCloseTo(100 - 40);
    expect(v.y).toBe(0.5); // nothing hidden above or below
    expect(coverCrop(600, 400, cell, panView(600, 400, cell, v, 9999, 0)).x).toBe(0);
    expect(coverCrop(600, 400, cell, panView(600, 400, cell, v, -9999, 0)).x).toBe(200);
  });
});
