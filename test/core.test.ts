import { describe, expect, it } from 'vitest';
import { buildIco, formatBytes, ICON_PACKS, replaceExtension } from '../src/core';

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

import { targetSize } from '../src/core/codec';
describe('targetSize', () => {
  it('keeps aspect ratio', () => {
    expect(targetSize(400, 200, 100)).toEqual([100, 50]);
    expect(targetSize(400, 200, undefined, 100)).toEqual([200, 100]);
    expect(targetSize(400, 200)).toEqual([400, 200]);
  });
});

import { dropSmallAreas, traceImageData } from '../src/core/trace';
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

  /** Paint rectangles [x, y, w, h, r, g, b, a] on an empty picture. */
  const paint = (n: number, rects: number[][]) => {
    const data = new Uint8ClampedArray(n * n * 4);
    for (const [x0, y0, w, h, ...c] of rects)
      for (let y = y0!; y < y0! + h!; y++) for (let x = x0!; x < x0! + w!; x++) data.set(c, (y * n + x) * 4);
    return { width: n, height: n, data };
  };
  const rings = (path: string) => path.match(/M/g)!.length;
  const pathsOf = (svg: string) => svg.match(/<path [^>]*>/g)!;

  it('paints shapes over each other instead of cutting holes, so no seam can show', () => {
    const [back, front, ...rest] = pathsOf(traceImageData(paint(64, [[0, 0, 64, 64, 255, 255, 255, 255], [16, 16, 32, 32, 200, 0, 0, 255]]), { mode: 'color', colors: 4 }));
    expect(rest).toEqual([]);
    expect(back).toContain('#ffffff');
    expect(rings(back!)).toBe(1);
    expect(front).toContain('#c80000');
  });
  it('puts a backdrop behind neighbors that fill the picture', () => {
    const [first, ...rest] = pathsOf(traceImageData(paint(64, [[0, 0, 40, 64, 0, 0, 200, 255], [40, 0, 24, 64, 200, 0, 0, 255]]), { mode: 'color', colors: 4 }));
    expect(first).toBe('<path fill="#0000c8" d="M0 0H64V64H0Z"/>');
    expect(rest).toHaveLength(2);
    expect(rest[0]).toContain('stroke="#0000c8"'); // painted first: reaches under its neighbor
    expect(rest[1]).not.toContain('stroke');
  });
  it('keeps transparent parts transparent', () => {
    const paths = pathsOf(traceImageData(paint(64, [[8, 8, 48, 48, 0, 0, 200, 255], [24, 24, 16, 16, 0, 0, 0, 0]]), { mode: 'color', colors: 4 }));
    expect(paths).toHaveLength(1);
    expect(rings(paths[0]!)).toBe(2); // the hole is really cut out
    expect(paths[0]).not.toContain('stroke'); // and its edge stays where it was
  });
  it('fills the place of shapes that are too small with the closest color around', () => {
    const img = paint(8, [[0, 0, 4, 8, 0, 0, 0, 255], [4, 0, 4, 8, 255, 255, 255, 255], [3, 3, 1, 2, 90, 90, 90, 255], [4, 3, 1, 2, 170, 170, 170, 255]]);
    const palette = [0, 255, 90, 170].map((v) => ({ r: v, g: v, b: v, a: 255 }));
    const grid = Int16Array.from({ length: 64 }, (_, i) => palette.findIndex((c) => c.r === img.data[i * 4]));
    dropSmallAreas(grid, img, palette, 10);
    expect([...grid.slice(24, 32)]).toEqual([0, 0, 0, 0, 1, 1, 1, 1]);
  });
});

import { dragRect, fitAspectRect, normalizeRect, nudgeRect, orientedSize, rotate } from '../src/core/transform';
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

import { ProgressAggregator, MATTING_MODELS } from '../src/core/matting-shared';
import { OCR_LICENSE } from '../src/core/ocr-client';
import { INPAINT_LICENSE } from '../src/core/inpaint-client';
describe('matting', () => {
  it('aggregates progress across files', () => {
    const a = new ProgressAggregator();
    a.update('a.onnx', 10, 100);
    expect(a.update('b.json', 5, 5)).toEqual({ loaded: 15, total: 105 });
    expect(a.update('a.onnx', 100, 100)).toEqual({ loaded: 105, total: 105 });
  });
  it('only ships permissively licensed models', () => {
    for (const m of Object.values(MATTING_MODELS)) expect(['MIT', 'Apache-2.0']).toContain(m.license);
    for (const l of [OCR_LICENSE, INPAINT_LICENSE]) expect(['MIT', 'Apache-2.0']).toContain(l);
  });
});

import { computeLayout, limitScale, moveItem, type MergeOptions } from '../src/core/merge';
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

import { anchorCenter, rotatedBox, tileGrid, unitOf } from '../src/core/watermark';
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

import { buildPdf, jpegOrientation, pageLayout } from '../src/core/pdf';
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

import { fitToSize } from '../src/core/target';
import { WorkerPool, isAbort } from '../src/core/pool';

describe('fitToSize', () => {
  // Fake encoder: bytes grow with quality and with pixel count.
  const fake = (base: number) => async (q: number, s: number) => ({ byteLength: Math.round(base * (0.2 + q) * s * s), q, s });
  it('keeps max quality when it already fits', async () => {
    const r = await fitToSize(fake(1000), 5000, { lossy: true });
    expect(r).toMatchObject({ quality: 92, scale: 1, fits: true });
  });
  it('binary-searches the highest fitting quality', async () => {
    const r = await fitToSize(fake(100_000), 80_000, { lossy: true });
    expect(r.fits).toBe(true);
    expect(r.scale).toBe(1);
    expect(r.data.byteLength).toBeLessThanOrEqual(80_000);
    expect(Math.round(100_000 * (0.2 + (r.quality + 1) / 100))).toBeGreaterThan(80_000); // next step up would not fit
    expect(r.tries).toBeLessThan(10);
  });
  it('scales down when even the lowest quality is too big, keeping a decent quality', async () => {
    const r = await fitToSize(fake(1_000_000), 100_000, { lossy: true });
    expect(r.fits).toBe(true);
    expect(r.scale).toBeLessThan(1);
    expect(r.data.byteLength).toBeLessThanOrEqual(100_000);
    expect(r.quality).toBeGreaterThanOrEqual(60);
    expect(r.quality).toBeLessThan(75); // not shrunk more than needed
    expect(r.data.byteLength).toBeGreaterThan(80_000); // uses most of the budget
  });
  it('shrinks lossless images by scale only', async () => {
    const r = await fitToSize(async (_q, s) => ({ byteLength: 400_000 * s * s }), 100_000, { lossy: false });
    expect(r).toMatchObject({ quality: 100, fits: true });
    expect(r.scale).toBeGreaterThan(0.44); // sqrt(100k/400k) = 0.5, minus a small safety margin
    expect(r.scale).toBeLessThanOrEqual(0.5);
  });
  it('reports failure for impossible targets', async () => {
    const r = await fitToSize(async () => ({ byteLength: 5000 }), 10, { lossy: true });
    expect(r.fits).toBe(false);
  });
});

class FakeWorker {
  static all: FakeWorker[] = [];
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  terminated = false;
  jobs: number[] = [];
  constructor() { FakeWorker.all.push(this); }
  postMessage(m: { id: number }) { this.jobs.push(m.id); this.onmessage?.({ data: { id: m.id, type: 'start' } }); }
  finish(id: number) { this.onmessage?.({ data: { id, ok: true, res: { data: new ArrayBuffer(0), mime: '', width: 1, height: 1 } } }); }
  terminate() { this.terminated = true; }
}

describe('WorkerPool cancellation', () => {
  const job = { kind: 'warmup', format: 'png' } as const;
  it('drops queued jobs and replaces the worker of a running one', async () => {
    FakeWorker.all = [];
    const pool = new WorkerPool(1, () => new FakeWorker() as unknown as Worker);
    const ac = new AbortController();
    const running = pool.run(job, { signal: ac.signal });
    const queued = pool.run(job, { signal: ac.signal });
    const other = pool.run(job); // not cancelled
    ac.abort();
    await expect(running).rejects.toSatisfy(isAbort);
    await expect(queued).rejects.toSatisfy(isAbort);
    expect(FakeWorker.all[0]!.terminated).toBe(true);
    const fresh = FakeWorker.all[1]!;
    expect(fresh.jobs).toEqual([3]); // the untouched job moved to the new worker
    fresh.finish(3);
    await expect(other).resolves.toMatchObject({ width: 1 });
  });
  it('a worker that fails to load fails its job only; the next job gets a new worker', async () => {
    FakeWorker.all = [];
    const pool = new WorkerPool(1, () => new FakeWorker() as unknown as Worker);
    const first = pool.run(job), second = pool.run(job);
    FakeWorker.all[0]!.onerror?.();
    await expect(first).rejects.toThrow('Worker failed');
    expect(FakeWorker.all[1]!.jobs).toEqual([2]);
    FakeWorker.all[1]!.finish(2);
    await expect(second).resolves.toMatchObject({ width: 1 });
    // Failing while idle: nothing to report, and no endless restarts.
    FakeWorker.all[1]!.onerror?.();
    expect(FakeWorker.all).toHaveLength(2);
    const third = pool.run(job);
    FakeWorker.all[2]!.finish(3);
    await expect(third).resolves.toMatchObject({ width: 1 });
  });
  it('rejects at once when already aborted', async () => {
    const pool = new WorkerPool(1, () => new FakeWorker() as unknown as Worker);
    await expect(pool.run(job, { signal: AbortSignal.abort() })).rejects.toSatisfy(isAbort);
  });
});

import { isHeicHeader, looksHeic } from '../src/core/heic';
describe('heic detection', () => {
  const ftyp = (major: string, ...compat: string[]) => {
    const brands = [major, '\0\0\0\0', ...compat].join('');
    const size = 8 + brands.length;
    return new Uint8Array([0, 0, 0, size, ...'ftyp'.split('').map((c) => c.charCodeAt(0)), ...brands.split('').map((c) => c.charCodeAt(0))]);
  };
  it('recognises iPhone HEIC headers', () => {
    expect(isHeicHeader(ftyp('heic', 'mif1', 'MiPr', 'miaf', 'MiHB', 'heic'))).toBe(true);
    expect(isHeicHeader(ftyp('mif1', 'mif1', 'heic'))).toBe(true);
  });
  it('rejects AVIF, which shares the container', () => {
    expect(isHeicHeader(ftyp('avif', 'mif1', 'miaf'))).toBe(false);
    expect(isHeicHeader(ftyp('mif1', 'avif', 'mif1'))).toBe(false);
    expect(isHeicHeader(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe(false);
  });
  it('checks type and extension', () => {
    expect(looksHeic(new File([], 'IMG_0001.HEIC'))).toBe(true);
    expect(looksHeic(new File([], 'x', { type: 'image/heif' }))).toBe(true);
    expect(looksHeic(new File([], 'x.jpg', { type: 'image/jpeg' }))).toBe(false);
  });
});

describe('fitToSize with non-linear codecs', () => {
  it('bisects scale when bytes shrink faster than pixel count', async () => {
    // Bytes ∝ scale^3 (e.g. noise smoothed away by downscaling): secant steps overshoot.
    const enc = async (q: number, s: number) => ({ byteLength: Math.round(3_000_000 * (0.2 + q) * s ** 3) });
    const r = await fitToSize(enc, 200_000, { lossy: true });
    expect(r.fits).toBe(true);
    expect(r.quality).toBeLessThan(75);
    expect(r.data.byteLength).toBeGreaterThan(150_000);
  });
});

import { pageFileStem, pageRenderScale, parsePageRange } from '../src/core/pdf-render';
describe('pdf → images helpers', () => {
  const a4 = { width: 595.28, height: 841.89 };
  it('renders at the requested dpi', () => {
    const r = pageRenderScale(a4, 300);
    expect(r).toMatchObject({ width: 2480, height: 3507, limited: false });
    expect(pageRenderScale(a4, 72)).toMatchObject({ width: 595, height: 841 });
  });
  it('caps huge pages to canvas limits', () => {
    const poster = { width: 2384, height: 3370 }; // A0
    const r = pageRenderScale(poster, 300);
    expect(r.limited).toBe(true);
    expect(Math.max(r.width, r.height)).toBeLessThanOrEqual(8192);
    expect(r.width * r.height).toBeLessThanOrEqual(40_000_000);
  });
  it('names pages with zero padding', () => {
    expect(pageFileStem('Report.PDF', 3, 120)).toBe('Report-p003');
    expect(pageFileStem('a.pdf', 7, 9)).toBe('a-p7');
  });
  it('parses page ranges', () => {
    expect(parsePageRange('1-3, 5, 8-', 10)).toEqual([1, 2, 3, 5, 8, 9, 10]);
    expect(parsePageRange('-2，4 4 99 0', 5)).toEqual([1, 2, 4]);
    expect(parsePageRange('5-3', 10)).toEqual([3, 4, 5]);
    expect(parsePageRange('abc', 10)).toEqual([]);
  });
});

import { adjustCrop, findHead, frameHead, ID_SPECS, layoutSheet, mmToPx, setJpegDpi, specPixels } from '../src/core/idphoto';
describe('id photo', () => {
  /** Synthetic portrait matte: oval head, neck, then shoulders widening to the bottom edge. */
  const person = (w: number, h: number, o: { cx: number; top: number; headW: number; headH: number; neckW: number; neckH: number; shoulderW: number }) => {
    const a = (x: number, y: number) => {
      const hy = o.top + o.headH / 2;
      if (y >= o.top && y <= o.top + o.headH) {
        const dy = (y - hy) / (o.headH / 2), dx = (x - o.cx) / (o.headW / 2);
        if (dx * dx + dy * dy <= 1) return 255;
      }
      const neckTop = o.top + o.headH * 0.85, neckBot = o.top + o.headH + o.neckH;
      if (y > neckTop && y <= neckBot && Math.abs(x - o.cx) <= o.neckW / 2) return 255;
      if (y > neckBot) {
        const t = Math.min(1, (y - neckBot) / (o.neckH * 2));
        return Math.abs(x - o.cx) <= (o.neckW + (o.shoulderW - o.neckW) * t) / 2 ? 255 : 0;
      }
      return 0;
    };
    return { a, w, h };
  };

  it('converts sizes at 300 dpi', () => {
    expect(specPixels(ID_SPECS.find((s) => s.id === 'cn-1in')!)).toEqual({ width: 295, height: 413 });
    expect(specPixels(ID_SPECS.find((s) => s.id === 'icao-35x45')!)).toEqual({ width: 413, height: 531 });
    expect(specPixels(ID_SPECS.find((s) => s.id === 'us-2x2')!)).toEqual({ width: 600, height: 600 });
    expect(mmToPx(48)).toBe(567);
  });

  it('finds the crown, chin and centre of a head', () => {
    const p = person(400, 500, { cx: 210, top: 80, headW: 120, headH: 160, neckW: 60, neckH: 40, shoulderW: 340 });
    const h = findHead(p.a, p.w, p.h)!;
    expect(h.confident).toBe(true);
    expect(Math.abs(h.top - 80)).toBeLessThanOrEqual(3);
    expect(Math.abs(h.cx - 210)).toBeLessThanOrEqual(2);
    expect(Math.abs(h.width - 120)).toBeLessThanOrEqual(4);
    // chin within 12% of the real head height (240 = top + headH)
    expect(Math.abs(h.chin - 240)).toBeLessThanOrEqual(160 * 0.12);
  });

  it('falls back when there are no shoulders', () => {
    const p = person(300, 300, { cx: 150, top: 40, headW: 150, headH: 200, neckW: 150, neckH: 200, shoulderW: 150 });
    const h = findHead(p.a, p.w, p.h)!;
    expect(h.confident).toBe(false);
    expect(h.chin).toBeGreaterThan(h.top + 100);
    expect(findHead(() => 0, 50, 50)).toBeNull();
  });

  it('frames the head per spec and applies zoom/pan', () => {
    const spec = ID_SPECS.find((s) => s.id === 'icao-35x45')!;
    const head = { top: 100, chin: 400, cx: 500, width: 220, confident: true };
    const r = frameHead(head, spec);
    expect((head.chin - head.top) / r.height).toBeCloseTo(spec.head, 5);
    expect((head.top - r.y) / r.height).toBeCloseTo(spec.top, 5);
    expect(r.x + r.width / 2).toBeCloseTo(500, 5);
    expect(r.width / r.height).toBeCloseTo(35 / 45, 5);
    const z = adjustCrop(r, 2, 10, -5);
    expect(z.width).toBeCloseTo(r.width / 2, 5);
    expect(z.x + z.width / 2).toBeCloseTo(510, 5);
    expect(z.y + z.height / 2).toBeCloseTo(r.y + r.height / 2 - 5, 5);
  });

  it('lays out a print sheet in the better orientation', () => {
    const sheet = { width: mmToPx(152.4), height: mmToPx(101.6) }; // 1800×1200
    const one = layoutSheet({ width: 295, height: 413 }, sheet, mmToPx(2), mmToPx(3));
    // 3×4 on the sheet turned upright beats 5×2 in landscape
    expect([one.cols, one.rows, one.width, one.height]).toEqual([3, 4, 1200, 1800]);
    expect(one.slots).toHaveLength(12);
    for (const s of one.slots) {
      expect(s.x).toBeGreaterThanOrEqual(0); expect(s.y).toBeGreaterThanOrEqual(0);
      expect(s.x + 295).toBeLessThanOrEqual(one.width); expect(s.y + 413).toBeLessThanOrEqual(one.height);
    }
    const two = layoutSheet({ width: 413, height: 579 }, sheet, mmToPx(2), mmToPx(3));
    expect(two.cols * two.rows).toBe(4);
  });

  it('writes 300 dpi into a JFIF header, or adds one', () => {
    const jfif = Uint8Array.of(0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9);
    const a = setJpegDpi(jfif, 300);
    expect([...a.subarray(13, 18)]).toEqual([1, 1, 44, 1, 44]);
    expect(jfif[13]).toBe(0); // input untouched
    const bare = Uint8Array.of(0xff, 0xd8, 0xff, 0xdb, 0, 2, 0xff, 0xd9);
    const b = setJpegDpi(bare, 300);
    expect(b.length).toBe(bare.length + 18);
    expect(String.fromCharCode(...b.subarray(6, 10))).toBe('JFIF');
    expect([...b.subarray(13, 18)]).toEqual([1, 1, 44, 1, 44]);
    expect(() => setJpegDpi(Uint8Array.of(1, 2), 300)).toThrow();
  });
});

import { faceFromLandmarks } from '../src/core/face';
import { headFromFace } from '../src/core/idphoto';
describe('id photo with face landmarks', () => {
  const lm = (pts: Record<number, [number, number]>) => { const a: { x: number; y: number }[] = Array.from({ length: 478 }, () => ({ x: 0, y: 0 })); for (const [i, [x, y]] of Object.entries(pts)) a[+i] = { x, y }; return a; };
  // Mirrored-order input: 234 is on the image right, iris 468 on the image right.
  const face = faceFromLandmarks(lm({ 10: [0.5, 0.3], 152: [0.5, 0.6], 234: [0.62, 0.45], 454: [0.38, 0.45], 468: [0.56, 0.42], 473: [0.44, 0.42] }), 1000, 1000);

  it('maps landmarks to pixels with left/right sorted', () => {
    expect(face.forehead).toEqual({ x: 500, y: 300 });
    expect(face.chin).toEqual({ x: 500, y: 600 });
    expect(face.left.x).toBeCloseTo(380); expect(face.right.x).toBeCloseTo(620);
    expect(face.eyeL.x).toBeCloseTo(440); expect(face.eyeR.x).toBeCloseTo(560);
  });

  it('takes the chin from the face and the crown from the hair above it', () => {
    // hair blob from y=180 over the face columns, plus a tall prop far to the left reaching y=0
    const a = (x: number, y: number) => ((x > 400 && x < 600 && y >= 180) || (x < 100) ? 255 : 0);
    const h = headFromFace(face, a, 1000, 1000);
    expect(h.top).toBe(180);
    expect(h.chin).toBe(600);
    expect(h.cx).toBeCloseTo(500);
    expect(h.eyes).toBeCloseTo(420);
    expect(h.confident).toBe(true);
  });

  it('ignores matte above the plausible crown and falls back when the matte is empty', () => {
    const tall = headFromFace(face, (x) => (x > 400 && x < 600 ? 255 : 0), 1000, 1000);
    expect(tall.top).toBeCloseTo(300 - 300 * 0.9, 0); // clamped to the search window
    const none = headFromFace(face, () => 0, 1000, 1000);
    expect(none.top).toBeCloseTo(300 - 300 * 0.3);
  });
});

import { faceTiles, landmarkBox, mergeFaceBoxes, overlap, padFaceBox } from '../src/core/face';

describe('finding every face', () => {
  it('tiles the image with overlapping squares, edge tiles moved inside', () => {
    const t = faceTiles(1000, 600, 300);
    expect(new Set(t.map((r) => r.w))).toEqual(new Set([300]));
    expect(t.map((r) => r.x).filter((x, i, a) => a.indexOf(x) === i)).toEqual([0, 175, 350, 525, 700]);
    expect(t.map((r) => r.y).filter((y, i, a) => a.indexOf(y) === i)).toEqual([0, 150, 300]);
    // Every point is covered, and neighbours overlap by at least a quarter.
    expect(t.every((r) => r.x + r.w <= 1000 && r.y + r.h <= 600)).toBe(true);
    expect(faceTiles(200, 100, 300)).toEqual([0, 50, 100].map((x) => ({ x, y: 0, w: 100, h: 100 })));
  });

  it('maps tile landmarks to image pixels and pads them to the head', () => {
    const b = landmarkBox([{ x: 0.25, y: 0.5 }, { x: 0.75, y: 0.25 }, { x: 0.5, y: 1 }], { x: 100, y: 200, w: 400, h: 400 });
    expect(b).toEqual({ x: 200, y: 300, w: 200, h: 300 });
    expect(padFaceBox(b, 1000, 1000)).toEqual({ x: 170, y: 210, w: 260, h: 414 });
    expect(padFaceBox({ x: 0, y: 0, w: 100, h: 100 }, 100, 100)).toEqual({ x: 0, y: 0, w: 100, h: 100 });
  });

  it('keeps one box per face, the largest', () => {
    const big = { x: 0, y: 0, w: 100, h: 100 }, part = { x: 50, y: 40, w: 50, h: 60 }, other = { x: 300, y: 0, w: 80, h: 80 };
    expect(overlap(big, part)).toBe(1);
    expect(overlap(big, other)).toBe(0);
    expect(mergeFaceBoxes([part, other, big])).toEqual([big, other]);
  });
});

import { BEAUTIFY_DEFAULTS, beautifyLayout, beautifyScale, type BeautifyOptions } from '../src/core/beautify';

describe('screenshot beautifier', () => {
  const opt = (o: Partial<BeautifyOptions>): BeautifyOptions => ({ ...BEAUTIFY_DEFAULTS, ...o });

  it('centres the window with padding relative to its size', () => {
    const l = beautifyLayout(1000, 600, opt({ frame: 'none', padding: 10, aspect: 'auto', radius: 20 }));
    expect(l.bar).toBe(0);
    expect(l).toMatchObject({ width: 1200, height: 800, window: { x: 100, y: 100, w: 1000, h: 600 }, image: { x: 100, y: 100 }, radius: 20 });
  });

  it('adds a title bar that scales with the screenshot', () => {
    const small = beautifyLayout(1000, 600, opt({ frame: 'macos', padding: 0 }));
    const big = beautifyLayout(2000, 1200, opt({ frame: 'macos', padding: 0 }));
    expect(small.bar).toBe(36);
    expect(big.bar).toBe(72);
    expect(small.image).toEqual({ x: 0, y: 36, w: 1000, h: 600 });
    expect(small.window.h).toBe(636);
    // Tiny screenshots still get a usable bar.
    expect(beautifyLayout(300, 200, opt({ frame: 'macos' })).bar).toBe(20);
  });

  it('widens or heightens the canvas to the chosen aspect ratio', () => {
    const sq = beautifyLayout(1000, 500, opt({ frame: 'none', padding: 0, aspect: '1:1' }));
    expect([sq.width, sq.height]).toEqual([1000, 1000]);
    expect(sq.window.y).toBe(250);
    const wide = beautifyLayout(500, 1000, opt({ frame: 'none', padding: 0, aspect: '16:9' }));
    expect([wide.width, wide.height]).toEqual([1778, 1000]);
  });

  it('caps the radius and the output size', () => {
    expect(beautifyLayout(100, 40, opt({ frame: 'none', radius: 60 })).radius).toBe(6);
    const huge = beautifyLayout(8000, 6000, opt({ padding: 20 }));
    const k = beautifyScale(huge);
    expect(huge.width * huge.height * k * k).toBeLessThanOrEqual(16_777_216 + 1);
  });
});

import { fitJpegBytes, pxToMm } from '../src/core/idphoto';
describe('ID photo file size', () => {
  // Fake encoder: size grows with quality.
  const enc = (k: number) => async (q: number) => ({ byteLength: Math.round(k * (0.2 + q * q)) });
  it('picks the highest quality under the limit', async () => {
    const r = await fitJpegBytes(enc(200_000), { maxBytes: 100 * 1024 });
    expect(r.fit).toBe('ok');
    expect(r.data.byteLength).toBeLessThanOrEqual(100 * 1024);
    expect((await enc(200_000)(r.quality + 0.01)).byteLength).toBeGreaterThan(100 * 1024);
  });
  it('keeps the best quality when it already fits, and goes higher to reach a minimum', async () => {
    expect((await fitJpegBytes(enc(50_000), { maxBytes: 200 * 1024 })).quality).toBe(0.95);
    const r = await fitJpegBytes(enc(18_000), { minBytes: 20 * 1024, maxBytes: 100 * 1024 });
    expect(r).toMatchObject({ quality: 1, fit: 'ok' });
  });
  it('reports what it cannot do instead of padding or going below the quality floor', async () => {
    expect((await fitJpegBytes(enc(5_000), { minBytes: 20 * 1024, maxBytes: 100 * 1024 })).fit).toBe('small');
    const big = await fitJpegBytes(enc(2_000_000), { maxBytes: 100 * 1024 });
    expect(big).toMatchObject({ fit: 'big', quality: 0.3 });
  });
  it('turns exact pixel sizes into the same pixels', () => {
    for (const px of [144, 192, 295, 358, 390, 413, 441, 567, 600]) expect(mmToPx(pxToMm(px))).toBe(px);
    expect(specPixels(ID_SPECS.find((s) => s.id === 'web-us-visa')!)).toEqual({ width: 600, height: 600 });
  });
});

describe('arrow keys on a box', () => {
  const r = { x: 50, y: 50, w: 100, h: 50 };
  it('moves and resizes by 1% of the image, inside it', () => {
    expect(nudgeRect(r, 'ArrowRight', false, 400, 300)).toEqual({ ...r, x: 54 });
    expect(nudgeRect({ ...r, y: 1 }, 'ArrowUp', false, 400, 300)).toEqual({ ...r, y: 0 });
    expect(nudgeRect(r, 'ArrowDown', true, 400, 300)).toEqual({ ...r, h: 54 });
    expect(nudgeRect(r, 'a', false, 400, 300)).toBeNull();
  });
  it('keeps a fixed ratio both ways', () => {
    for (const [key, w] of [['ArrowRight', 104], ['ArrowLeft', 96], ['ArrowDown', 104], ['ArrowUp', 96]] as const) {
      expect(nudgeRect(r, key, true, 400, 300, 2)).toEqual({ ...r, w, h: w / 2 });
    }
  });
});

import { canvasScale, limitFinder, SAFE_PIXELS } from '../src/core/canvas-limit';

describe('canvas limit', () => {
  it('tries nothing for pictures every device can draw', () => {
    const limit = limitFinder(() => { throw new Error('tried'); });
    expect(limit(SAFE_PIXELS)).toBe(SAFE_PIXELS);
  });
  it('stays at the safe size where larger canvases are blank, and tries once', () => {
    const tried: number[] = [];
    const limit = limitFinder((side) => { tried.push(side); return false; });
    expect(limit(24_470_208)).toBe(SAFE_PIXELS);
    expect(limit(48_771_072)).toBe(SAFE_PIXELS);
    expect(tried).toEqual([5000]);
  });
  it('goes no further than needed, up to the device limit', () => {
    const tried: number[] = [];
    const limit = limitFinder((side) => { tried.push(side); return side <= 8192; }); // iOS 18
    expect(limit(24_470_208)).toBe(25_000_000);
    expect(tried).toEqual([5000]);
    expect(limit(100_000_000)).toBe(8192 * 8192);
    expect(limit(150_000_000)).toBe(8192 * 8192);
    expect(tried).toEqual([5000, 7072, 8192, 10_000]);
  });
  it('sets no limit where every size works', () => {
    expect(limitFinder(() => true)(150_000_000)).toBe(Infinity);
  });
  it('keeps rounded sizes inside the limit, long strips too', () => {
    for (const [w, h] of [[4284, 5712], [8064, 6048], [800, 60_000]] as const) {
      const k = canvasScale(w, h, SAFE_PIXELS), px = Math.round(w * k) * Math.round(h * k);
      expect(px).toBeLessThanOrEqual(SAFE_PIXELS);
      expect(px).toBeGreaterThan(SAFE_PIXELS * 0.98);
    }
    expect(canvasScale(4000, 3000, SAFE_PIXELS)).toBe(1);
  });
});
