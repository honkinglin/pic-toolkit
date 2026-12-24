import gifenc from 'gifenc';
import { PDFDocument, rgb } from 'pdf-lib';

import { button, download, expect, fill, imageInfo, makeImage, openTool, panelButton, radio, test, ui, upload, zipNames } from './helpers';

const { GIFEncoder, quantize, applyPalette } = gifenc; // CommonJS in Node

test('crop: exports the cropped image', async ({ page }) => {
  await openTool(page, 'crop');
  await upload(page, await makeImage(page, { w: 800, h: 600 }));
  await radio(page, '1:1').click();
  const f = await download(page, () => panelButton(page, ui.download).click());
  const info = await imageInfo(page, f.buffer);
  expect(info.width).toBe(info.height);
  expect(info.width).toBeGreaterThan(100);
});

test('icons: favicon pack as a ZIP', async ({ page }) => {
  await openTool(page, 'icons');
  await upload(page, await makeImage(page, { scene: 'logo', w: 512, h: 512 }));
  const f = await download(page, () => panelButton(page, ui.downloadAll).click());
  const names = zipNames(f.buffer);
  expect(names).toContain('favicon.ico');
  expect(names.length).toBeGreaterThan(3);
});

test('vectorize: PNG to SVG', async ({ page }) => {
  await openTool(page, 'vectorize');
  await upload(page, await makeImage(page, { scene: 'logo', w: 300, h: 300 }));
  const f = await download(page, () => panelButton(page, ui.downloadSvg).click());
  expect(f.name).toMatch(/\.svg$/);
  expect(f.buffer.toString()).toMatch(/^<svg[\s\S]*<path/);
});

test('vectorize: a picture without transparency gives an SVG without gaps', async ({ page }) => {
  await openTool(page, 'vectorize');
  await upload(page, await makeImage(page, { w: 800, h: 600 }));
  const f = await download(page, () => panelButton(page, ui.downloadSvg).click());
  const gaps = await page.evaluate(async (svg) => {
    const im = new Image();
    im.src = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    await im.decode();
    const c = document.createElement('canvas'); c.width = 800; c.height = 600;
    const g = c.getContext('2d')!; g.drawImage(im, 0, 0);
    return g.getImageData(0, 0, 800, 600).data.filter((v, i) => i % 4 === 3 && v < 250).length;
  }, f.buffer.toString());
  expect(gaps).toBe(0);
});

test('vectorize: the SVG is compared with the original', async ({ page }) => {
  await openTool(page, 'vectorize');
  await upload(page, await makeImage(page, { w: 800, h: 600, name: 'one.png' }));
  const after = page.locator('.cmp-b');
  await expect(after).toHaveAttribute('alt', `${ui.svgResult}: one.svg`);
  await expect(page.locator('.stagebar .dim')).toContainText(ui.paths);
  await radio(page, ui.cmpDiff).click();
  const status = page.locator('.cmp-diff [role=status]');
  await expect(status).toContainText('%');
  // New settings: the view stays as chosen and measures the new result.
  const was = await status.textContent();
  await page.getByLabel(ui.colors).fill('2');
  await expect(status).not.toHaveText(was!);
  await expect(status).toContainText('%');

  // Another picture: the old SVG is not compared with it.
  await upload(page, await makeImage(page, { w: 400, h: 300, hue: 200, name: 'two.png' }));
  await expect(after).toHaveAttribute('alt', `${ui.svgResult}: two.svg`);
  await expect(page.locator('.cmp-a')).toHaveAttribute('alt', `${ui.original}: two.png`);
});

test('merge: two images stacked vertically', async ({ page }) => {
  await openTool(page, 'merge');
  await upload(page, [await makeImage(page, { w: 400, h: 300, name: 'a.png' }), await makeImage(page, { w: 400, h: 200, hue: 200, name: 'b.png' })]);
  const f = await download(page, () => panelButton(page, ui.download).click());
  const info = await imageInfo(page, f.buffer);
  expect([info.width, info.height]).toEqual([400, 500]);
});

test('watermark: default text on a photo', async ({ page }) => {
  await openTool(page, 'watermark');
  const src = await makeImage(page, { type: 'image/jpeg', w: 800, h: 600 });
  await upload(page, src);
  const f = await download(page, () => panelButton(page, ui.download).click());
  const info = await imageInfo(page, f.buffer);
  expect([info.type, info.width, info.height]).toEqual(['jpeg', 800, 600]);
  expect(f.buffer.equals(src.buffer)).toBe(false);
});

test('beautify: screenshot on a background, bigger than the input', async ({ page }) => {
  await openTool(page, 'beautify');
  await upload(page, await makeImage(page, { w: 640, h: 400 }));
  const f = await download(page, () => panelButton(page, ui.download).click());
  const info = await imageInfo(page, f.buffer);
  expect(info.width).toBeGreaterThan(640);
  expect(info.height).toBeGreaterThan(400);
});

test('grid: cut into pieces, ZIP of tiles', async ({ page }) => {
  await openTool(page, 'grid');
  await upload(page, await makeImage(page, { w: 900, h: 900 }));
  await button(page, new RegExp(fill(ui.gdCut, { n: '(\\d+)' }))).click();
  const f = await download(page, () => button(page, /Download ZIP/).click());
  expect(zipNames(f.buffer).length).toBeGreaterThanOrEqual(4);
});

test('redact: a drawn box is blurred, and face search runs', async ({ page }) => {
  await openTool(page, 'redact');
  await upload(page, await makeImage(page, { w: 800, h: 600 }));
  // Self-hosted face model on an image without faces.
  await button(page, ui.rdFaces).click();
  await expect(page.getByText(ui.rdFacesNone)).toBeVisible({ timeout: 60_000 });
  const stage = page.locator('.rd-stage');
  const b = (await stage.boundingBox())!;
  await page.mouse.move(b.x + b.width * 0.2, b.y + b.height * 0.25);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width * 0.5, b.y + b.height * 0.6, { steps: 5 });
  await page.mouse.up();
  await expect(page.getByText(fill(ui.rdCount, { n: 1 }))).toBeVisible();
  const f = await download(page, () => panelButton(page, ui.download).click());
  const info = await imageInfo(page, f.buffer);
  expect([info.width, info.height]).toEqual([800, 600]);
});

test('images to PDF', async ({ page }) => {
  await openTool(page, 'pdf');
  await upload(page, [await makeImage(page, { name: 'a.png' }), await makeImage(page, { type: 'image/jpeg', name: 'b.jpg' })]);
  const f = await download(page, () => panelButton(page, ui.downloadPdf).click());
  const doc = await PDFDocument.load(f.buffer);
  expect(doc.getPageCount()).toBe(2);
});

test('PDF to images', async ({ page }) => {
  const doc = await PDFDocument.create();
  for (const c of [rgb(0.9, 0.2, 0.2), rgb(0.2, 0.4, 0.9)]) {
    const p = doc.addPage([300, 200]);
    p.drawRectangle({ x: 20, y: 20, width: 260, height: 160, color: c });
  }
  await openTool(page, 'pdf-to-image');
  await upload(page, { name: 'two.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) });
  const f = await download(page, () => panelButton(page, fill(ui.downloadPages, { k: 2 })).click());
  expect(zipNames(f.buffer).length).toBe(2);
});

test('gif: make one from images, then split it', async ({ page }) => {
  await openTool(page, 'gif');
  const frames = [];
  for (const [i, hue] of [0, 120, 240].entries()) frames.push(await makeImage(page, { w: 160, h: 120, hue, name: `f${i}.png` }));
  await upload(page, frames);
  const g = await download(page, () => panelButton(page, fill(ui.gfDownload, { f: 'GIF' })).click());
  expect(g.buffer.subarray(0, 6).toString()).toBe('GIF89a');

  // Split a GIF made outside the site.
  const enc = GIFEncoder();
  for (const v of [40, 140, 240]) {
    const px = new Uint8Array(32 * 32 * 4).map((_, i) => (i % 4 === 3 ? 255 : i % 4 === 0 ? v : 60));
    const pal = quantize(px, 16);
    enc.writeFrame(applyPalette(px, pal), 32, 32, { palette: pal, delay: 100 });
  }
  enc.finish();
  await radio(page, ui.gf_split).click();
  await upload(page, { name: 'three.gif', mimeType: 'image/gif', buffer: Buffer.from(enc.bytes()) });
  const z = await download(page, () => panelButton(page, fill(ui.gfZip, { n: 3 })).click());
  expect(zipNames(z.buffer).length).toBe(3);
});

test('scan: a photographed page to PDF', async ({ page }) => {
  await openTool(page, 'scan');
  await upload(page, await makeImage(page, { scene: 'doc', w: 900, h: 1200, type: 'image/jpeg' }));
  const f = await download(page, () => panelButton(page, fill(ui.scDownloadPdf, { n: 1 })).click());
  expect((await PDFDocument.load(f.buffer)).getPageCount()).toBe(1);
});
