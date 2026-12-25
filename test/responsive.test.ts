import { describe, expect, it } from 'vitest';
import { packQuality, pictureHtml, planWidths, uniqueNames, webName, type PackFile } from '../src/core/responsive';

describe('planWidths', () => {
  it('sorts, and never enlarges: the picture’s own width replaces bigger ones, once', () => {
    expect(planWidths(4000, [1920, 480, 960])).toEqual([480, 960, 1920]);
    expect(planWidths(1000, [480, 960, 1280, 1920])).toEqual([480, 960, 1000]);
    expect(planWidths(960, [480, 960, 1920])).toEqual([480, 960]);
    expect(planWidths(300, [480])).toEqual([300]);
    expect(planWidths(300, [])).toEqual([300]);
  });
});

describe('names', () => {
  it('are safe in URLs and srcset, and unique', () => {
    expect(webName('My Photo, final (2).JPG')).toBe('my-photo-final-2');
    expect(webName('封面 图.png')).toBe('封面-图');
    expect(webName('a.b.c.png')).toBe('a-b-c');
    expect(webName('???.png')).toBe('image');
    expect(uniqueNames(['a', 'a', 'a-2', 'a'])).toEqual(['a', 'a-2', 'a-2-2', 'a-3']);
  });
});

it('AVIF gets a lower number than WebP, still a valid one', () => {
  expect(packQuality('webp', 0.75)).toBe(0.75);
  expect(packQuality('avif', 0.75)).toBeLessThan(0.75);
  expect(packQuality('avif', 0.01)).toBeGreaterThan(0);
});

describe('pictureHtml', () => {
  const f = (format: PackFile['format'], width: number) => ({ name: `cat-${width}.${format === 'jpeg' ? 'jpg' : format}`, format, width, height: width / 2 });
  const pack = { sources: [f('webp', 480), f('webp', 1920), f('avif', 480), f('avif', 1920)], fallback: f('jpeg', 480) };

  it('lists AVIF before WebP, every width, and reserves the space', () => {
    expect(pictureHtml(pack, { path: '/images' })).toBe(`<picture>
  <source type="image/avif" sizes="100vw"
    srcset="/images/cat-480.avif 480w,
            /images/cat-1920.avif 1920w">
  <source type="image/webp" sizes="100vw"
    srcset="/images/cat-480.webp 480w,
            /images/cat-1920.webp 1920w">
  <img src="/images/cat-480.jpg" alt="" width="1920" height="960"
    loading="lazy" decoding="async" style="max-width: 100%; height: auto">
</picture>`);
  });

  it('knows how wide the picture is shown, at most its own size', () => {
    const html = pictureHtml(pack, { shownWidth: 800, lazy: false });
    expect(html).toContain('sizes="(min-width: 800px) 800px, 100vw"');
    expect(html).toContain('width="800" height="400"');
    expect(html).toContain('fetchpriority="high"');
    expect(html).not.toContain('lazy');
    expect(pictureHtml(pack, { shownWidth: 5000 })).toContain('width="1920"');
  });

  it('escapes the folder', () => {
    const html = pictureHtml(pack, { path: ' my pics,1/"><script>/ ' });
    expect(html).toContain('my%20pics%2C1/&quot;>&lt;script>/cat-480.jpg');
    expect(html).not.toContain('<script');
  });
});
