// The compressor's Auto format: the best of several, or the original.
import { readMetadata } from '../src/core/metadata';
import { button, download, expect, fixture, imageInfo, makeImage, openTool, panelButton, radio, test, ui, upload, type FileArg } from './helpers';
import type { Page } from '@playwright/test';

const compress = async (page: Page, file: FileArg) => {
  await openTool(page, 'compress');
  await upload(page, file);
  await radio(page, ui.autoFormat).click();
  await expect(page.getByLabel(ui.lossless)).toBeHidden();
};
const result = async (page: Page) => {
  await button(page, ui.runCompress).click();
  const f = await download(page, () => panelButton(page, ui.download).click());
  return { ...f, meta: await page.locator('.file .meta').innerText() };
};

/** Smooth noise: photo-like, hard for lossless formats. */
const noisy = async (page: Page, type: string, quality: number, w = 800, h = 600): Promise<FileArg> => {
  const b64 = await page.evaluate(async ({ type, quality, w, h }) => {
    const c = new OffscreenCanvas(w, h), g = c.getContext('2d')!, d = g.createImageData(w, h);
    let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < d.data.length; i += 4) { const x = (i / 4) % w, y = Math.floor(i / 4 / w); for (let k = 0; k < 3; k++) d.data[i + k] = 128 + 80 * Math.sin(x / 40 + k) * Math.cos(y / 30) + (rnd() - 0.5) * 24; d.data[i + 3] = 255; }
    g.putImageData(d, 0, 0);
    const u = new Uint8Array(await (await c.convertToBlob({ type, quality })).arrayBuffer());
    let t = ''; for (const b of u) t += String.fromCharCode(b);
    return btoa(t);
  }, { type, quality, w, h });
  return { name: `noisy.${type.split('/')[1]}`, mimeType: type, buffer: Buffer.from(b64, 'base64') };
};

test('auto: a picture with flat colors stays lossless, a photo goes lossy', async ({ page }) => {
  await compress(page, await makeImage(page, { scene: 'text', w: 900, h: 300 }));
  let r = await result(page);
  expect(r.name).toBe('text.webp');
  expect(r.buffer.toString('latin1')).toContain('VP8L');
  expect(r.meta).toContain(ui.autoLossless);

  const src = await noisy(page, 'image/png', 1);
  await compress(page, src);
  r = await result(page);
  const info = await imageInfo(page, r.buffer);
  expect(['webp', 'avif']).toContain(info.type);
  expect([info.width, info.height]).toEqual([800, 600]);
  expect(r.buffer.length).toBeLessThan(src.buffer.length / 4);
});

test('auto: keeps an original that is already small, without its location', async ({ page }) => {
  // Made with the site's own encoder: Safari's canvas can't write WebP.
  await openTool(page, 'compress');
  await upload(page, await noisy(page, 'image/png', 1));
  await radio(page, 'WebP').click();
  await page.locator('#q').fill('20');
  const src = { ...await result(page), mimeType: 'image/webp' };
  await compress(page, src);
  await page.locator('#q').fill('95');
  let r = await result(page);
  expect(r.name).toBe(src.name);
  expect(r.meta).toContain(ui.autoKept);
  expect(r.buffer.equals(src.buffer)).toBe(true);

  // Under a size limit the file already meets: same picture, GPS gone.
  const gps = fixture('gps.jpg', 'image/jpeg');
  expect(readMetadata(gps.buffer).exif?.gps).toBeTruthy();
  await compress(page, gps);
  await radio(page, ui.bySize).click();
  await page.getByLabel(ui.maxSize, { exact: true }).first().fill('5000');
  r = await result(page);
  expect(r.name).toBe('gps.jpg');
  expect(readMetadata(r.buffer).exif?.gps).toBeFalsy();
});

test('auto: under a size limit', async ({ page }) => {
  await openTool(page, 'compress');
  await compress(page, await noisy(page, 'image/png', 1));
  await radio(page, ui.bySize).click();
  await page.getByLabel(ui.maxSize, { exact: true }).first().fill('40');
  const r = await result(page);
  expect(r.buffer.length).toBeLessThanOrEqual(40 * 1024);
  expect(['webp', 'avif']).toContain((await imageInfo(page, r.buffer)).type);
  await radio(page, ui.byQuality).click();
});
