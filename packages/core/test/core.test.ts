import { describe, expect, it } from 'vitest';
import { buildIco, formatBytes, ICON_PACKS, replaceExtension } from '../src';

describe('ico', () => {
  it('writes a valid header and directory', async () => {
    const png = new Uint8Array([1, 2, 3, 4]);
    const blob = buildIco([{ size: 16, data: png }, { size: 256, data: png }]);
    const v = new DataView(await blob.arrayBuffer());
    expect(v.getUint16(2, true)).toBe(1);
    expect(v.getUint16(4, true)).toBe(2);
    expect(v.getUint8(6)).toBe(16);
    expect(v.getUint8(6 + 16)).toBe(0); // 256 is encoded as 0
    expect(v.getUint32(6 + 12, true)).toBe(6 + 32);
    expect(blob.size).toBe(6 + 32 + 8);
  });
});

describe('helpers', () => {
  it('replaces extensions', () => {
    expect(replaceExtension('a.b.png', 'webp')).toBe('a.b.webp');
    expect(replaceExtension('noext', 'jpg')).toBe('noext.jpg');
  });
  it('formats bytes', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2.0 KB');
  });
  it('icon packs have unique names', () => {
    for (const pack of Object.values(ICON_PACKS)) {
      expect(new Set(pack.map((i) => i.name)).size).toBe(pack.length);
    }
  });
});

import { targetSize } from '../src/codec';
describe('targetSize', () => {
  it('keeps aspect ratio', () => {
    expect(targetSize(400, 200, 100)).toEqual([100, 50]);
    expect(targetSize(400, 200, undefined, 100)).toEqual([200, 100]);
    expect(targetSize(400, 200)).toEqual([400, 200]);
  });
});

import { traceImageData } from '../src/trace';
describe('traceImageData', () => {
  const square = (n: number) => {
    const data = new Uint8ClampedArray(n * n * 4).fill(255);
    for (let y = n / 4; y < (n * 3) / 4; y++)
      for (let x = n / 4; x < (n * 3) / 4; x++) { const i = (y * n + x) * 4; data[i] = data[i + 1] = data[i + 2] = 0; }
    return { width: n, height: n, data };
  };
  it('produces an svg with paths, size and viewBox', () => {
    const svg = traceImageData(square(64), { mode: 'bw', detail: 0.8 });
    expect(svg.startsWith('<svg width="64" height="64"')).toBe(true);
    expect(svg).toContain('viewBox');
    expect(svg).toContain('<path');
  });
  it('scales output size', () => {
    const svg = traceImageData(square(64), { mode: 'color', colors: 4, scale: 2 });
    expect(svg).toContain('width="128" height="128"');
  });
});

import { dragRect, fitAspectRect, normalizeRect, orientedSize, rotate } from '../src/transform';
describe('transform', () => {
  it('swaps size for quarter turns', () => {
    expect(orientedSize(400, 200, 90)).toEqual([200, 400]);
    expect(orientedSize(400, 200, 180)).toEqual([400, 200]);
    expect(rotate(0, -90)).toBe(270);
    expect(rotate(270, 90)).toBe(0);
  });
  it('fits an aspect rect centered', () => {
    const r = fitAspectRect(400, 200, 1);
    expect(r).toEqual({ x: 100, y: 0, w: 200, h: 200 });
  });
  it('moves within bounds', () => {
    const r = dragRect({ x: 10, y: 10, w: 100, h: 100 }, 'move', 1000, -1000, 400, 300);
    expect(r).toEqual({ x: 300, y: 0, w: 100, h: 100 });
  });
  it('resizes freely and clamps to the image', () => {
    const r = dragRect({ x: 50, y: 50, w: 100, h: 100 }, 'se', 1000, 1000, 400, 300);
    expect(r).toEqual({ x: 50, y: 50, w: 350, h: 250 });
    const s = dragRect({ x: 50, y: 50, w: 100, h: 100 }, 'w', 500, 0, 400, 300, null, 8);
    expect(s.w).toBe(8);
  });
  it('keeps aspect ratio while dragging and never leaves bounds', () => {
    for (const handle of ['ne', 'nw', 'se', 'sw', 'n', 's', 'e', 'w'] as const) {
      const r = dragRect({ x: 100, y: 100, w: 160, h: 90 }, handle, 120, -80, 400, 300, 16 / 9);
      expect(r.w / r.h).toBeCloseTo(16 / 9, 5);
      expect(r.x).toBeGreaterThanOrEqual(-1e-9);
      expect(r.y).toBeGreaterThanOrEqual(-1e-9);
      expect(r.x + r.w).toBeLessThanOrEqual(400 + 1e-9);
      expect(r.y + r.h).toBeLessThanOrEqual(300 + 1e-9);
    }
  });
  it('normalizes to whole pixels inside bounds', () => {
    expect(normalizeRect({ x: -5, y: 10.4, w: 500, h: 20.6 }, 400, 300)).toEqual({ x: 0, y: 10, w: 400, h: 21 });
  });
});

import { ProgressAggregator, MATTING_MODELS } from '../src/matting-shared';
describe('matting', () => {
  it('aggregates progress across files', () => {
    const a = new ProgressAggregator();
    a.update('a.onnx', 10, 100);
    expect(a.update('b.json', 5, 5)).toEqual({ loaded: 15, total: 105 });
    expect(a.update('a.onnx', 100, 100)).toEqual({ loaded: 105, total: 105 });
  });
  it('only ships permissively licensed models', () => {
    for (const m of Object.values(MATTING_MODELS)) expect(['MIT', 'Apache-2.0']).toContain(m.license);
  });
});

import { computeLayout, limitScale, moveItem, type MergeOptions } from '../src/merge';
describe('merge layout', () => {
  const base: MergeOptions = { layout: 'vertical', match: 'max', gap: 10, padding: 0, columns: 2 };
  const sizes = [{ w: 100, h: 50 }, { w: 200, h: 100 }];
  it('stacks vertically at the widest width', () => {
    const r = computeLayout(sizes, base);
    expect(r.width).toBe(200);
    expect(r.height).toBe(100 + 10 + 100);
    expect(r.placements[0]).toMatchObject({ x: 0, y: 0, w: 200, h: 100 });
    expect(r.placements[1]).toMatchObject({ y: 110, w: 200, h: 100 });
  });
  it('matches the smallest width', () => {
    const r = computeLayout(sizes, { ...base, match: 'min' });
    expect(r.width).toBe(100);
    expect(r.placements[1]).toMatchObject({ w: 100, h: 50 });
  });
  it('keeps originals and centers them', () => {
    const r = computeLayout(sizes, { ...base, match: 'original', padding: 5 });
    expect(r.width).toBe(210);
    expect(r.placements[0]).toMatchObject({ x: 55, w: 100 });
  });
  it('lays out horizontally', () => {
    const r = computeLayout(sizes, { ...base, layout: 'horizontal' });
    expect(r.height).toBe(100);
    expect(r.width).toBe(200 + 10 + 200);
  });
  it('lays out a grid with centered contained cells', () => {
    const r = computeLayout([...sizes, { w: 100, h: 100 }], { ...base, layout: 'grid', columns: 2 });
    expect(r.width).toBe(2 * 200 + 10);
    expect(r.height).toBe(2 * 100 + 10);
    expect(r.placements[2]).toMatchObject({ x: 50, y: 110, w: 100, h: 100 });
  });
  it('limits oversized output', () => {
    expect(limitScale(1000, 1000)).toBe(1);
    expect(limitScale(32768, 1000)).toBeCloseTo(0.5);
    expect(limitScale(20000, 20000)).toBeCloseTo(0.5); // pixel cap wins over side cap
  });
  it('reorders items', () => {
    expect(moveItem(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a']);
    expect(moveItem(['a', 'b'], 1, 1)).toEqual(['a', 'b']);
    expect(moveItem(['a', 'b'], 5, 0)).toEqual(['a', 'b']);
  });
  it('handles an empty list', () => {
    expect(computeLayout([], base).placements).toEqual([]);
  });
});

import { anchorCenter, rotatedBox, tileGrid, unitOf } from '../src/watermark';
describe('watermark geometry', () => {
  it('rotates bounding boxes', () => {
    expect(rotatedBox(100, 20, 0)).toEqual({ w: 100, h: 20 });
    const r = rotatedBox(100, 20, 90);
    expect(r.w).toBeCloseTo(20); expect(r.h).toBeCloseTo(100);
  });
  it('anchors inside margins', () => {
    expect(anchorCenter(1000, 500, 100, 20, 'tl', 10)).toEqual({ x: 60, y: 20 });
    expect(anchorCenter(1000, 500, 100, 20, 'mc', 10)).toEqual({ x: 500, y: 250 });
    expect(anchorCenter(1000, 500, 100, 20, 'br', 10)).toEqual({ x: 940, y: 480 });
  });
  it('tiles cover the whole rotated image', () => {
    const W = 800, H = 600, pts = tileGrid(W, H, 100, 50);
    const reach = Math.hypot(W, H) / 2;
    expect(Math.max(...pts.map((p) => p.x))).toBeGreaterThanOrEqual(reach);
    expect(Math.min(...pts.map((p) => p.y))).toBeLessThanOrEqual(-reach);
    expect(pts.length).toBeLessThan(2000);
  });
  it('uses the shorter side as the unit', () => {
    expect(unitOf(2000, 1000)).toBe(10);
  });
});

import { buildPdf, jpegOrientation, pageLayout } from '../src/pdf';
describe('pdf', () => {
  it('fits images on A4 with auto orientation', () => {
    const L = pageLayout(2000, 1000, { size: 'a4', orientation: 'auto', marginMm: 0 });
    expect(L.pageW).toBeCloseTo(841.89); // landscape
    expect(L.w).toBeCloseTo(841.89);
    expect(L.h).toBeCloseTo(420.945);
    expect(L.y).toBeCloseTo((595.28 - 420.945) / 2);
  });
  it('honours forced orientation and margins', () => {
    const L = pageLayout(2000, 1000, { size: 'letter', orientation: 'portrait', marginMm: 25.4 });
    expect(L.pageW).toBe(612);
    expect(L.x).toBeCloseTo(72);
    expect(L.w).toBeCloseTo(612 - 144);
  });
  it('sizes "fit" pages to the image', () => {
    expect(pageLayout(800, 600, { size: 'fit', orientation: 'auto', marginMm: 0 })).toMatchObject({ pageW: 600, pageH: 450, x: 0, y: 0 });
  });
  it('reads EXIF orientation', () => {
    // SOI, APP1 "Exif\0\0", little-endian TIFF, IFD0 with 1 entry: 0x0112 SHORT = 6
    const tiff = [0x49, 0x49, 0x2a, 0x00, 0x08, 0, 0, 0, 0x01, 0x00, 0x12, 0x01, 0x03, 0x00, 0x01, 0, 0, 0, 0x06, 0x00, 0, 0, 0, 0, 0, 0];
    const app1 = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0, app1.length + 2, ...app1, 0xff, 0xda, 0, 2]);
    expect(jpegOrientation(bytes)).toBe(6);
    expect(jpegOrientation(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2]))).toBe(1);
    expect(jpegOrientation(new Uint8Array([0x89, 0x50]))).toBe(1);
  });
  it('builds a multi-page PDF', async () => {
    // 1×1 red PNG
    const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
    const bytes = await buildPdf([{ bytes: png, kind: 'png', width: 1, height: 1 }, { bytes: png, kind: 'png', width: 1, height: 1 }], { size: 'a4', orientation: 'auto', marginMm: 10 });
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-');
    const { PDFDocument } = await import('pdf-lib');
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(2);
    expect(doc.getPage(0).getWidth()).toBeCloseTo(595.28, 1);
  });
});
