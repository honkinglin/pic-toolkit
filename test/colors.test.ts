import { describe, expect, it } from 'vitest';
import { extractPalette, formatColor, paletteCss, rgbToHex, rgbToHsl, textOn } from '../src/core/palette';
import { base64Snippets, bytesToBase64, parseBase64Image, sniffImageType } from '../src/core/base64';

/** RGBA pixels: `n` of each colour. */
function pixels(parts: [[number, number, number, number?], number][]) {
  const out: number[] = [];
  for (const [[r, g, b, a = 255], n] of parts) for (let i = 0; i < n; i++) out.push(r, g, b, a);
  return new Uint8ClampedArray(out);
}

describe('colour formats', () => {
  it('converts to hex, rgb and hsl', () => {
    expect(rgbToHex([255, 0, 128])).toBe('#FF0080');
    expect(rgbToHsl([255, 0, 0])).toEqual([0, 100, 50]);
    expect(rgbToHsl([0, 0, 255])).toEqual([240, 100, 50]);
    expect(rgbToHsl([128, 128, 128])).toEqual([0, 0, 50]);
    expect(formatColor([37, 99, 235], 'rgb')).toBe('rgb(37, 99, 235)');
    expect(formatColor([37, 99, 235], 'hsl')).toBe('hsl(221, 83%, 53%)');
  });

  it('picks readable text colour', () => {
    expect(textOn([255, 255, 0])).toBe('#000000');
    expect(textOn([30, 30, 120])).toBe('#ffffff');
  });
});

describe('palette', () => {
  it('finds the dominant colours, most common first, with their share', () => {
    const p = extractPalette(pixels([[[250, 10, 10], 600], [[10, 10, 250], 300], [[10, 240, 10], 100]]), 3);
    expect(p.map((s) => rgbToHex(s.rgb))).toEqual(['#FA0A0A', '#0A0AFA', '#0AF00A']);
    expect(p.map((s) => s.share)).toEqual([0.6, 0.3, 0.1]);
  });

  it('ignores transparent pixels and stops when colours run out', () => {
    const p = extractPalette(pixels([[[0, 0, 0, 0], 1000], [[200, 100, 50], 10]]), 6);
    expect(p).toEqual([{ rgb: [200, 100, 50], share: 1 }]);
    expect(extractPalette(pixels([[[0, 0, 0, 0], 5]]), 4)).toEqual([]);
  });

  it('writes CSS variables', () => {
    expect(paletteCss([{ rgb: [255, 255, 255], share: 1 }])).toBe(':root {\n  --color-1: #FFFFFF;\n}');
  });
});

describe('base64', () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

  it('recognises image types from their bytes', () => {
    expect(sniffImageType(png)).toBe('image/png');
    expect(sniffImageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(sniffImageType(new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 '))).toBe('image/webp');
    expect(sniffImageType(new TextEncoder().encode('\0\0\0\x1cftypavif'))).toBe('image/avif');
    expect(sniffImageType(new TextEncoder().encode('  <svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBe('image/svg+xml');
    expect(sniffImageType(new TextEncoder().encode('hello'))).toBeNull();
  });

  it('reads data URIs, bare, wrapped, line-broken and URL-safe Base64', () => {
    const b64 = bytesToBase64(png);
    for (const text of [
      `data:image/png;base64,${b64}`, b64, `"${b64}"`, `url("data:image/png;base64,${b64}");`,
      `.logo { background: url("data:image/png;base64,${b64}") no-repeat; }`, `<img src="data:image/png;base64,${b64}" alt="x">`, `![x](data:image/png;base64,${b64})`,
      b64.replace(/(.{4})/g, '$1\n'), `data:image/png;base64,${b64.replace(/(.{4})/g, '$1\n')}`, b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
    ]) {
      const r = parseBase64Image(text);
      expect(r).toMatchObject({ mime: 'image/png' });
      expect([...(r as { bytes: Uint8Array }).bytes]).toEqual([...png]);
    }
  });

  it('explains what is wrong with bad input', () => {
    expect(parseBase64Image('  ')).toEqual({ error: 'empty' });
    expect(parseBase64Image('not base64 at all!')).toEqual({ error: 'invalid' });
    expect(parseBase64Image('data:image/png,abc')).toEqual({ error: 'invalid' });
    expect(parseBase64Image(bytesToBase64(new TextEncoder().encode('just some text')))).toEqual({ error: 'not-image' });
  });

  it('builds embed snippets', () => {
    const s = base64Snippets('data:image/png;base64,AAAA', 'a "b"');
    expect(s.base64).toBe('AAAA');
    expect(s.html).toBe('<img src="data:image/png;base64,AAAA" alt="a &quot;b&quot;">');
    expect(s.css).toBe('background-image: url("data:image/png;base64,AAAA");');
  });
});

describe('palette on flat graphics', () => {
  it('reports the exact colour, not one blended with anti-aliased edges', () => {
    // 90 pure amber pixels plus 10 edge pixels blended towards teal, which a plain average would pull in.
    const p = extractPalette(pixels([[[251, 191, 36], 90], [[200, 170, 60], 10], [[15, 118, 110], 200]]), 2);
    expect(p.map((s) => rgbToHex(s.rgb))).toEqual(['#0F766E', '#FBBF24']);
  });
});
