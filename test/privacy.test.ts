import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  blockAverages, clipRect, cuts, gridCells, hasMetadata, mosaicPixels, orientationTiff, pageCells, parseTiff, readMetadata,
  redactBlock, SOCIAL_SIZES, stripMetadata,
} from '../src/core';

// Fixtures were written by Apple ImageIO with fake data: GPS 31.2304 N 121.4737 E, "iPhone 15 Pro",
// owner "Jane", serial, IPTC caption, an embedded thumbnail, orientation 6 and a Display P3 profile.
const fixture = (n: string) => new Uint8Array(readFileSync(new URL(`./fixtures/${n}`, import.meta.url)));
const indexOf = (b: Uint8Array, seq: number[], from = 0) => {
  for (let i = from; i <= b.length - seq.length; i++) if (seq.every((v, k) => b[i + k] === v)) return i;
  return -1;
};

describe('metadata: read', () => {
  it.each(['gps.jpg', 'gps.heic', 'gps.png'])('finds camera, owner and GPS in %s', (n) => {
    const r = readMetadata(fixture(n));
    expect(hasMetadata(r)).toBe(true);
    expect(r.exif).toMatchObject({ make: 'Apple', model: 'iPhone 15 Pro', owner: 'Jane', serial: 'SN12345', taken: '2024:05:01 10:20:30' });
    expect(r.exif!.gps!.lat).toBeCloseTo(31.2304, 4);
    expect(r.exif!.gps!.lon).toBeCloseTo(121.4737, 4);
    expect(r.exif!.gps!.alt).toBeCloseTo(12.5);
    expect(r.exif!.exposure).toBe('1/120 s · f/1.8 · ISO 100 · 6.9 mm');
    expect(r.orientation).toBe(6);
    expect(r.bytes).toBeGreaterThan(1000);
  });

  it('reports format, thumbnail, IPTC and color profile', () => {
    const j = readMetadata(fixture('gps.jpg'));
    expect(j).toMatchObject({ format: 'jpeg', iptc: true, icc: true });
    expect(j.exif!.thumbnail).toBe(true);
    expect(readMetadata(fixture('gps.heic')).format).toBe('heic');
    expect(readMetadata(fixture('gps.png'))).toMatchObject({ format: 'png', xmp: true, icc: true });
  });

  it('parses little-endian TIFF and survives garbage', () => {
    const le = new Uint8Array([0x49, 0x49, 42, 0, 8, 0, 0, 0, 1, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0, 3, 0, 0, 0, 0, 0, 0, 0]);
    expect(parseTiff(le)).toMatchObject({ orientation: 3, tags: 1 });
    expect(parseTiff(orientationTiff(8))).toMatchObject({ orientation: 8, tags: 1 });
    expect(parseTiff(new Uint8Array([1, 2, 3]))).toBeUndefined();
    expect(readMetadata(new Uint8Array(100)).format).toBe('other');
    expect(stripMetadata(new Uint8Array(100))).toBeNull();
    const cut = fixture('gps.jpg').subarray(0, 300); // truncated inside the EXIF block
    expect(() => readMetadata(cut)).not.toThrow();
  });
});

describe('metadata: strip', () => {
  it('JPEG: drops EXIF, IPTC and thumbnail, keeps orientation, profile and the image data byte for byte', () => {
    const src = fixture('gps.jpg');
    const out = stripMetadata(src)!;
    const r = readMetadata(out);
    expect(hasMetadata(r)).toBe(false);
    expect(r).toMatchObject({ orientation: 6, icc: true, bytes: 0 });
    expect(r.exif).toBeUndefined();
    const scan = out.subarray(indexOf(out, [0xff, 0xda])); // the main image's scan data, through EOI
    expect(src.subarray(src.length - scan.length)).toEqual(scan);
    expect(new TextDecoder().decode(out)).not.toContain('Jane');
  });

  it('JPEG: removes extra images after the end of the main image', () => {
    const src = fixture('gps.jpg');
    const withExtra = new Uint8Array([...src, ...new Uint8Array(500).fill(7), 0xff, 0xd9]);
    expect(readMetadata(withExtra).extra).toBe(true);
    expect(stripMetadata(withExtra)!.length).toBe(stripMetadata(src)!.length);
  });

  it('PNG: drops eXIf and text chunks, keeps pixels, writes a valid orientation chunk', () => {
    const src = fixture('gps.png');
    const out = stripMetadata(src)!;
    const r = readMetadata(out);
    expect(hasMetadata(r)).toBe(false);
    expect(r).toMatchObject({ orientation: 6, icc: true });
    const idat = [0x49, 0x44, 0x41, 0x54];
    expect(out.subarray(indexOf(out, idat))).toEqual(src.subarray(indexOf(src, idat)));
    expect(new TextDecoder().decode(out)).not.toContain('Jane');
  });

  it('HEIC: zeroes Exif and XMP items in place, so offsets stay valid', () => {
    const src = fixture('gps.heic');
    const out = stripMetadata(src)!;
    expect(out.length).toBe(src.length);
    expect(hasMetadata(readMetadata(out))).toBe(false);
    expect(new TextDecoder().decode(out)).not.toMatch(/Jane|iPhone/);
  });

  it('WebP: drops EXIF/XMP chunks and their VP8X flags', () => {
    const chunk = (type: string, data: number[]) => {
      const len = data.length;
      return [...type].map((c) => c.charCodeAt(0)).concat([len & 255, len >> 8, 0, 0], data, len & 1 ? [0] : []);
    };
    const tiff = [0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x10, 0, 2, 0, 0, 0, 4, 0x41, 0x42, 0x43, 0, 0, 0, 0, 0]; // Model "ABC"
    const body = [
      ...[...'WEBP'].map((c) => c.charCodeAt(0)),
      ...chunk('VP8X', [0x0c, 0, 0, 0, 9, 0, 0, 9, 0, 0]),
      ...chunk('VP8 ', [1, 2, 3, 4, 5]),
      ...chunk('EXIF', tiff),
      ...chunk('XMP ', [...'<x:xmpmeta/>'].map((c) => c.charCodeAt(0))),
    ];
    const src = new Uint8Array([...[...'RIFF'].map((c) => c.charCodeAt(0)), body.length & 255, body.length >> 8, 0, 0, ...body]);
    const r = readMetadata(src);
    expect(r).toMatchObject({ format: 'webp', xmp: true, exif: { model: 'ABC' } });
    const out = stripMetadata(src)!;
    expect(hasMetadata(readMetadata(out))).toBe(false);
    expect(out[20]! & 0x0c).toBe(0); // VP8X flags cleared
    expect(new DataView(out.buffer).getUint32(4, true)).toBe(out.length - 8);
  });

  it('is idempotent', () => {
    for (const n of ['gps.jpg', 'gps.png', 'gps.heic']) {
      const once = stripMetadata(fixture(n))!;
      expect(stripMetadata(once)).toEqual(once);
    }
  });
});

describe('redact', () => {
  it('scales the block with the image and strength', () => {
    expect(redactBlock(1000, 500, 5)).toBe(20);
    expect(redactBlock(100, 100, 1)).toBe(4);
    expect(redactBlock(4000, 3000, 99)).toBe(160);
  });

  it('clips and normalises regions', () => {
    expect(clipRect({ x: 50, y: 50, w: -60, h: 20.5 }, 100, 60)).toEqual({ x: 0, y: 50, w: 50, h: 10 });
    expect(clipRect({ x: 200, y: 0, w: 10, h: 10 }, 100, 100)).toBeNull();
  });

  it('replaces every pixel of a block by the block average', () => {
    const w = 3, h = 2, d = new Uint8ClampedArray(w * h * 4);
    [0, 100, 200, 50, 150, 250].forEach((v, i) => d.set([v, v, v, 255], i * 4));
    const avg = blockAverages(d, w, h, 2);
    expect([avg.cols, avg.rows]).toEqual([2, 1]);
    expect(avg.data[0]).toBe(75); // (0+100+50+150)/4
    expect(avg.data[4]).toBe(225); // (200+250)/2, edge cell
    mosaicPixels(d, w, h, 2);
    expect([d[0], d[4], d[12], d[16], d[8], d[20]]).toEqual([75, 75, 75, 75, 225, 225]);
  });

  it('ignores fully transparent pixels when averaging color', () => {
    const d = new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 0]);
    const avg = blockAverages(d, 2, 1, 2);
    expect([...avg.data]).toEqual([255, 0, 0, 128]);
  });
});

describe('grid', () => {
  it('cuts without gaps or overlaps', () => {
    expect(cuts(0, 100, 3)).toEqual([0, 33, 67, 100]);
    const cells = gridCells({ x: 10, y: 0, w: 1000, h: 1000 }, 3, 3);
    expect(cells).toHaveLength(9);
    expect(cells[0]).toEqual({ x: 10, y: 0, w: 333, h: 333 });
    expect(cells[8]).toEqual({ x: 677, y: 667, w: 333, h: 333 });
    expect(cells.reduce((n, c) => n + c.w * c.h, 0)).toBe(1000 * 1000);
  });

  it('splits a long image into pages, merging a thin last sliver', () => {
    expect(pageCells(900, 2500, 3 / 4).map((c) => c.h)).toEqual([1200, 1300]); // 100px sliver merged
    expect(pageCells(900, 3000, 3 / 4).map((c) => c.h)).toEqual([1200, 1200, 600]);
    expect(pageCells(900, 600, 3 / 4)).toEqual([{ x: 0, y: 0, w: 900, h: 600 }]);
  });

  it('has unique social presets', () => {
    expect(new Set(SOCIAL_SIZES.map((s) => s.id)).size).toBe(SOCIAL_SIZES.length);
  });
});
