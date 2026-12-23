import { readMetadata } from '../src/core/metadata';
import en from '../src/i18n/en.json' with { type: 'json' };
import vercel from '../vercel.json' with { type: 'json' };
import { TOOL_IDS } from '../src/i18n/index';
import { PAIRS } from '../src/i18n/pairs';
import { button, download, panelButton, expect, fill, fixture, imageInfo, makeImage, openTool, radio, test, ui, upload, zipNames } from './helpers';

test('home links every tool, and every tool page opens', async ({ page }) => {
  await page.goto('/');
  for (const id of Object.keys(en.tools)) await expect(page.locator(`a.tool[href="/${id}"]`).first()).toBeAttached();
  for (const [id, t] of Object.entries(en.tools)) {
    await openTool(page, id);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(t.name);
  }
});

test('pages are cross-origin isolated, with the headers vercel.json sends', async ({ page }) => {
  // Threads (multithreaded ONNX Runtime and AVIF) need SharedArrayBuffer, which needs isolation.
  const sent = vercel.headers.find((h) => h.source === '/(.*)')!.headers;
  const res = await page.goto('/convert');
  for (const key of ['Cross-Origin-Opener-Policy', 'Cross-Origin-Embedder-Policy']) {
    expect(res!.headers()[key.toLowerCase()]).toBe(sent.find((h) => h.key === key)?.value);
  }
  expect(await page.evaluate(() => [crossOriginIsolated, typeof SharedArrayBuffer])).toEqual([true, 'function']);
});

test('convert: PNG to WebP, and HEIC is read', async ({ page }) => {
  await openTool(page, 'convert');
  await upload(page, [await makeImage(page), fixture('gps.heic', 'image/heic')]);
  await radio(page, 'WebP').click();
  await button(page, ui.runConvert).click();
  const f = await download(page, () => button(page, ui.downloadAll).click());
  expect(zipNames(f.buffer).sort()).toEqual(['gps.webp', 'photo.webp']);
});

test('compress: JPEG gets smaller', async ({ page }) => {
  await openTool(page, 'compress');
  const src = await makeImage(page, { type: 'image/jpeg', w: 1200, h: 900 });
  await upload(page, src);
  await button(page, ui.runCompress).click();
  const f = await download(page, () => panelButton(page, ui.download).click());
  const info = await imageInfo(page, f.buffer);
  expect([info.width, info.height]).toEqual([1200, 900]);
  expect(f.buffer.length).toBeLessThan(src.buffer.length);
});

test('resize: to a set width, keeping the aspect ratio', async ({ page }) => {
  await openTool(page, 'resize');
  await upload(page, await makeImage(page, { w: 800, h: 600 }));
  await page.getByLabel(ui.width).fill('400');
  await button(page, ui.runResize).click();
  const f = await download(page, () => panelButton(page, ui.download).click());
  const info = await imageInfo(page, f.buffer);
  expect([info.width, info.height]).toEqual([400, 300]);
});

test('exif: warns about GPS and removes it', async ({ page }) => {
  await openTool(page, 'exif');
  const src = fixture('gps.jpg', 'image/jpeg');
  const before = readMetadata(src.buffer).exif!;
  expect(before.gps).toBeDefined(); expect(before.model).toBe('iPhone 15 Pro');
  await upload(page, src);
  await expect(page.getByText(fill(ui.exGpsAlert, { n: 1 }))).toBeVisible();
  await button(page, fill(ui.exClean, { n: 1 })).click();
  const f = await download(page, () => panelButton(page, ui.download).click());
  expect((await imageInfo(page, f.buffer)).type).toBe('jpeg');
  // Location, camera and date are gone; only the orientation is kept.
  const after = readMetadata(f.buffer);
  expect(after.exif).toBeUndefined();
  expect(after.orientation).toBe(before.orientation);
});

test('color: picks a pixel and finds the palette', async ({ page }) => {
  await openTool(page, 'color');
  await upload(page, await makeImage(page, { scene: 'logo', w: 400, h: 300 }));
  await radio(page, '5').click();
  await expect(page.locator('.cl-list').last()).toContainText('#2563EB');
  const canvas = page.locator('.cl-canvas');
  const box = (await canvas.boundingBox())!;
  await canvas.click({ position: { x: box.width / 2, y: box.height / 2 } });
  await expect(page.locator('.cl-list').first()).toContainText('#2563EB');
  const f = await download(page, () => button(page, ui.clSavePng).click());
  expect((await imageInfo(page, f.buffer)).type).toBe('png');
});

test('base64: image to data URI and back', async ({ page }) => {
  await openTool(page, 'base64');
  const src = await makeImage(page, { w: 64, h: 48 });
  await upload(page, src);
  const text = await page.locator('textarea.b64-text').inputValue();
  expect(text).toBe(`data:image/png;base64,${src.buffer.toString('base64')}`);
  await radio(page, ui.b64_decode).click();
  await page.locator('textarea.b64-in').fill(`<img src="${text}" alt="">`);
  await expect(page.locator('.panel .engine')).toContainText('PNG · 64×48');
  const f = await download(page, () => panelButton(page, ui.download).click());
  expect(f.buffer.equals(src.buffer)).toBe(true);
});

test('every page has its own link preview image', async ({ request }) => {
  const pages = ['', ...TOOL_IDS, ...PAIRS.map((p) => p.slug)].flatMap((p) => [`/${p}`, p ? `/zh/${p}` : '/zh']);
  const seen = new Set<string>();
  for (const path of pages) {
    const html = await (await request.get(path)).text();
    const image = new URL(html.match(/property="og:image" content="([^"]+)"/)![1]!); // absolute, as networks require
    expect(image.pathname, path).toMatch(path.startsWith('/zh') ? /^\/og\/zh\// : /^\/og\/en\//);
    expect(html, path).toContain('name="twitter:card" content="summary_large_image"');
    const res = await request.get(image.pathname);
    expect(res.status(), image.pathname).toBe(200);
    expect(res.headers()['content-type'], image.pathname).toBe('image/png');
    seen.add(image.pathname);
  }
  expect(seen.size).toBe(pages.length);
});
