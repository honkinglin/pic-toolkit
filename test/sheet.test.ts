import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { cutLines, ID_SPECS, layoutMixed, layoutSheet, mmToPx, SHEETS, sheetPdf, specPixels, type IdSpecId, type MixedLayout } from '../src/core';

const px = (id: IdSpecId) => specPixels(ID_SPECS.find((s) => s.id === id)!);
const sheetPx = (id: keyof typeof SHEETS) => ({ width: mmToPx(SHEETS[id].widthMm), height: mmToPx(SHEETS[id].heightMm) });
const mix = (a: IdSpecId, b: IdSpecId, s: keyof typeof SHEETS) => layoutMixed([px(a), px(b)], sheetPx(s), mmToPx(2), mmToPx(3));

/** Every photo inside the margins, and `gap` apart from every other one. */
function sound(L: MixedLayout, sizes: { width: number; height: number }[], gap: number, margin: number) {
  const r = L.slots.map((s) => ({ x: s.x, y: s.y, r: s.x + sizes[s.photo]!.width, b: s.y + sizes[s.photo]!.height }));
  return r.every((a, i) => a.x >= margin - 1 && a.y >= margin - 1 && a.r <= L.width - margin + 1 && a.b <= L.height - margin + 1
    && r.slice(i + 1).every((b) => a.r + gap <= b.x || b.r + gap <= a.x || a.b + gap <= b.y || b.b + gap <= a.y));
}

describe('ID photo print sheets with two sizes', () => {
  it('put 1-inch and 2-inch photos on one 6-inch sheet', () => {
    const L = mix('cn-1in', 'cn-2in', '6in')!;
    expect(L.counts).toEqual([5, 4]);
    expect([L.width, L.height]).toEqual([1800, 1200]);
    expect(mix('cn-2in', 'cn-1in', '6in')!.counts).toEqual([4, 5]);
  });

  it('fit 5- and 7-inch paper too', () => {
    const one = (id: IdSpecId, s: keyof typeof SHEETS) => layoutSheet(px(id), sheetPx(s), mmToPx(2), mmToPx(3));
    expect(sheetPx('5in')).toEqual({ width: 1500, height: 1050 });
    expect(sheetPx('7in')).toEqual({ width: 2100, height: 1500 });
    expect([one('cn-1in', '5in').slots.length, one('cn-2in', '5in').slots.length]).toEqual([9, 4]);
    expect([one('cn-1in', '7in').slots.length, one('cn-2in', '7in').slots.length]).toEqual([18, 9]);
    // Every printed size fits on the smallest paper.
    for (const s of ID_SPECS.filter((x) => x.group !== 'web')) expect(one(s.id, '5in').slots.length, s.id).toBeGreaterThan(0);
  });

  it('keep every pair apart and inside the sheet', () => {
    const ids = ID_SPECS.filter((s) => s.group !== 'web').map((s) => s.id);
    for (const s of Object.keys(SHEETS) as (keyof typeof SHEETS)[]) for (const a of ids) for (const b of ids) {
      const L = mix(a, b, s);
      if (s === 'a4') expect(L, `${a} ${b}`).not.toBeNull();
      if (!L) continue;
      expect(sound(L, [px(a), px(b)], mmToPx(2), mmToPx(3)), `${a} ${b} ${s}`).toBe(true);
      expect(L.slots.filter((x) => x.photo === 0).length).toBe(L.counts[0]);
      expect(L.slots.filter((x) => x.photo === 1).length).toBe(L.counts[1]);
    }
  });

  it('say when two sizes do not fit together', () => {
    expect(layoutMixed([{ width: 900, height: 1100 }, { width: 900, height: 1100 }], { width: 1200, height: 1800 }, 24, 35)).toBeNull();
  });

  it('cutting marks stay outside the photo and inside the gap', () => {
    const p = { width: 100, height: 200 }, len = 10;
    expect(cutLines({ x: 50, y: 50 }, p, 'none', len)).toEqual([]);
    expect(cutLines({ x: 50, y: 50 }, p, 'lines', len)).toHaveLength(4);
    const marks = cutLines({ x: 50, y: 50 }, p, 'marks', len);
    expect(marks).toHaveLength(8);
    for (const [x1, y1, x2, y2] of marks) {
      expect(x1 < 50 || x1 > 150 || y1 < 50 || y1 > 250).toBe(true);
      expect(Math.min(x1, x2)).toBeGreaterThanOrEqual(40); expect(Math.max(x1, x2)).toBeLessThanOrEqual(160);
      expect(Math.min(y1, y2)).toBeGreaterThanOrEqual(40); expect(Math.max(y1, y2)).toBeLessThanOrEqual(260);
    }
  });

  it('the PDF page has the size of the paper', async () => {
    // Smallest JPEG header pdf-lib accepts: SOI + SOF0 for a 6×4 gray picture.
    const jpeg = Uint8Array.of(0xff, 0xd8, 0xff, 0xc0, 0, 11, 8, 0, 4, 0, 6, 1, 1, 0x11, 0, 0xff, 0xd9);
    const doc = await PDFDocument.load(await sheetPdf(jpeg, 1800, 1200, 300, 'ID photos'));
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getPage(0).getSize()).toEqual({ width: 432, height: 288 }); // 6×4 in
    expect(String(doc.catalog.getOrCreateViewerPreferences().getPrintScaling())).toBe('None');
  });
});
