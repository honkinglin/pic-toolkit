// Photos larger than one canvas may be on older iPhones (16.7 million pixels up to iOS 17, blank beyond it).
// The limit is imitated here, in pages and workers: drawing on a larger canvas does nothing, as there.
import { PDFDocument, rgb } from 'pdf-lib';
import type { Page } from '@playwright/test';
import { button, download, expect, fill, imageInfo, openTool, panelButton, radio, test, ui, upload, zipNames, type FileArg } from './helpers';

const LIMIT = 16_777_216, W = 4284, H = 5712; // 24 megapixels, the iPhone 15's default
const smallCanvas = `(() => {
  for (const C of [self.CanvasRenderingContext2D, self.OffscreenCanvasRenderingContext2D]) if (C) for (const m of ['drawImage', 'fillRect', 'putImageData', 'fill', 'fillText']) {
    const real = C.prototype[m];
    C.prototype[m] = function (...a) { if (this.canvas.width * this.canvas.height <= ${LIMIT}) return real.apply(this, a); };
  }
})();\n`;

test.beforeEach(async ({ page, context }) => {
  await page.addInitScript(smallCanvas);
  await context.route(/worker[^/]*\.m?js$/, async (route) => {
    const r = await route.fetch();
    await route.fulfill({ response: r, body: smallCanvas + (await r.text()) });
  });
});

/** Rows of 8 colors, so a missing or shifted part shows; or the shape of a person for the cut-out. */
async function bigPhoto(page: Page, person = false): Promise<FileArg> {
  const other = await page.context().newPage(); // drawn without the limit
  const b64 = await other.evaluate(async ([W, H, person]) => {
    const frame = document.body.appendChild(document.createElement('iframe'));
    const c = Object.assign(frame.contentDocument!.createElement('canvas'), { width: W, height: H }), g = c.getContext('2d')!;
    for (let i = 0; i < 8; i++) { g.fillStyle = `rgb(${40 + i * 25},${220 - i * 25},${(i % 3) * 100})`; g.fillRect(0, (i * H!) / 8, W!, H! / 8); }
    if (person) {
      const oval = (color: string, x: number, y: number, rx: number, ry: number) => { g.fillStyle = color; g.beginPath(); g.ellipse(x * W!, y * H!, rx * W!, ry * H!, 0, 0, Math.PI * 2); g.fill(); };
      g.fillStyle = '#dfe6ee'; g.fillRect(0, 0, W!, H!);
      oval('#2a5a9c', 0.5, 1, 0.42, 0.34); oval('#3a2a20', 0.5, 0.36, 0.2, 0.19); oval('#e2b08e', 0.5, 0.62, 0.08, 0.1); oval('#e8b996', 0.5, 0.41, 0.16, 0.17);
      for (const x of [0.43, 0.57]) oval('#222', x, 0.39, 0.02, 0.01);
      oval('#b0504a', 0.5, 0.5, 0.05, 0.01);
    }
    return c.toDataURL('image/jpeg', 0.9).split(',')[1]!;
  }, [W, H, +person]);
  await other.close();
  return { name: 'big.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(b64, 'base64') };
}

/** Largest color difference from the photo's rows, near the left edge, in the \`from\`–\`to\` part of the picture. */
async function rowError(page: Page, buffer: Buffer, type = 'jpeg', from = 0, to = 1) {
  return page.evaluate(async ([b64, type, from, to]) => {
    const bm = await createImageBitmap(await (await fetch(`data:image/${type};base64,${b64}`)).blob());
    const g = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })!;
    let worst = 0;
    for (let i = 0; i < 8; i++) for (const at of [0.2, 0.8]) {
      const y = (i + at) / 8;
      if (y < from || y > to) continue;
      g.drawImage(bm, 12, Math.floor(((y - from) / (to - from)) * bm.height), 1, 1, 0, 0, 1, 1);
      const p = g.getImageData(0, 0, 1, 1).data;
      worst = Math.max(worst, Math.abs(p[0]! - (40 + i * 25)), Math.abs(p[1]! - (220 - i * 25)), Math.abs(p[2]! - (i % 3) * 100));
    }
    return worst;
  }, [buffer.toString('base64'), type, from, to] as const);
}

async function expectWhole(page: Page, buffer: Buffer) {
  const { type, width, height } = await imageInfo(page, buffer);
  expect(await rowError(page, buffer, type)).toBeLessThan(12);
  expect(width * height).toBeLessThanOrEqual(LIMIT);
  expect(width * height).toBeGreaterThan(LIMIT * 0.95); // no smaller than needed
  expect(width / height).toBeCloseTo(W / H, 2);
}

test('crop, on a canvas as large as the device allows', async ({ page }) => {
  await openTool(page, 'crop');
  await upload(page, await bigPhoto(page));
  await expect(page.getByText(ui.scaledDown)).toBeVisible();
  await radio(page, 'JPG').click();
  await expectWhole(page, (await download(page, () => panelButton(page, ui.download).click())).buffer);
});

test('watermark', async ({ page }) => {
  await openTool(page, 'watermark');
  await upload(page, await bigPhoto(page));
  await expect(page.getByText(ui.scaledDown)).toBeVisible();
  await expectWhole(page, (await download(page, () => panelButton(page, ui.download).click())).buffer);
});

test('filters: the whole photo at full size, past the canvas limit', async ({ page }) => {
  await openTool(page, 'filters');
  await upload(page, await bigPhoto(page));
  await page.getByRole('slider', { name: ui.toFade }).fill('1'); // goes through the color tables, changes next to nothing
  const f = await download(page, () => panelButton(page, ui.download).click());
  expect(await imageInfo(page, f.buffer)).toEqual({ type: 'jpeg', width: W, height: H });
  expect(await rowError(page, f.buffer)).toBeLessThan(12);
});

test('merge: one photo, then two', async ({ page }) => {
  await openTool(page, 'merge');
  const photo = await bigPhoto(page);
  await upload(page, photo);
  await radio(page, 'JPG').click();
  await expectWhole(page, (await download(page, () => panelButton(page, ui.download).click())).buffer);
  await upload(page, { ...photo, name: 'b.jpg' });
  await expect(page.locator('.thumbtile:not(.add)')).toHaveCount(2);
  const { buffer } = await download(page, () => panelButton(page, ui.download).click());
  const { width, height } = await imageInfo(page, buffer);
  expect(width * height).toBeLessThanOrEqual(LIMIT);
  expect(height / width).toBeCloseTo((2 * H) / W, 2);
  // The first photo is the upper half.
  expect(await page.evaluate(async (b64) => {
    const bm = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${b64}`)).blob());
    const g = new OffscreenCanvas(1, 1).getContext('2d')!;
    return [0.03, 0.53].map((y) => { g.drawImage(bm, 12, Math.floor(y * bm.height), 1, 1, 0, 0, 1, 1); return Math.abs(g.getImageData(0, 0, 1, 1).data[1]! - 220) < 12; });
  }, buffer.toString('base64'))).toEqual([true, true]);
});

test('blur & redact', async ({ page }) => {
  await openTool(page, 'redact');
  await upload(page, await bigPhoto(page));
  const b = (await page.locator('.rd-stage').boundingBox())!;
  await page.mouse.move(b.x + b.width * 0.5, b.y + b.height * 0.4);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width * 0.8, b.y + b.height * 0.6, { steps: 4 });
  await page.mouse.up();
  await expectWhole(page, (await download(page, () => panelButton(page, ui.download).click())).buffer);
});

test('collage: complete at the largest size, and no larger than one canvas', async ({ page }) => {
  await openTool(page, 'collage');
  await upload(page, await bigPhoto(page));
  await radio(page, '3:4').click();
  await page.getByRole('slider', { name: ui.margin }).fill('0');
  await radio(page, '3240').click();
  const save = async () => (await download(page, () => panelButton(page, ui.download).click())).buffer;
  const f = await save();
  expect(await imageInfo(page, f)).toMatchObject({ width: 3240, height: 4320 });
  expect(await rowError(page, f)).toBeLessThan(12);
  await radio(page, '9:16').click(); // 3240×5760 is over the limit
  await expect(page.getByText(ui.scaledDown)).toBeVisible();
  const tall = await save(), { width, height } = await imageInfo(page, tall);
  expect(width * height).toBeLessThanOrEqual(LIMIT);
  expect(width * height).toBeGreaterThan(LIMIT * 0.95);
  expect(await rowError(page, tall)).toBeLessThan(12);
});

test('long screenshot: the same picture twice is kept once', async ({ page }) => {
  await openTool(page, 'long-screenshot');
  const photo = await bigPhoto(page);
  await upload(page, [photo, { ...photo, name: 'b.jpg' }]);
  await expect(page.locator('.ls-joints > li')).toContainText('removed');
  await radio(page, 'JPG').click();
  await expectWhole(page, (await download(page, () => panelButton(page, ui.download).click())).buffer);
});

test('annotate', async ({ page }) => {
  await openTool(page, 'annotate');
  await upload(page, await bigPhoto(page));
  await button(page, ui.anAdd).click();
  await expectWhole(page, (await download(page, () => panelButton(page, ui.download).click())).buffer);
});

test('object eraser', async ({ page }) => {
  await openTool(page, 'erase');
  await upload(page, await bigPhoto(page));
  const b = (await page.locator('.er-stage').boundingBox())!;
  await page.mouse.move(b.x + b.width * 0.6, b.y + b.height * 0.45);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width * 0.7, b.y + b.height * 0.45, { steps: 4 });
  await page.mouse.up();
  await expect(page.getByText(fill(ui.erCount, { n: 1 }))).toBeVisible({ timeout: 60_000 });
  await expectWhole(page, (await download(page, () => panelButton(page, ui.download).click())).buffer);
});

test('grid: every piece has its part of the photo', async ({ page }) => {
  await openTool(page, 'grid');
  await upload(page, await bigPhoto(page));
  await button(page, new RegExp(fill(ui.gdCut, { n: '(\\d+)' }))).click();
  const f = await download(page, () => button(page, /Download ZIP/).click());
  expect(zipNames(f.buffer).length).toBe(9);
  // The pieces shown are the files in the ZIP: none is blank.
  const dark = await page.evaluate(async () => {
    const out: number[] = [];
    for (const im of document.querySelectorAll<HTMLImageElement>('img[src^="blob:"]')) {
      await im.decode();
      const g = new OffscreenCanvas(1, 1).getContext('2d')!;
      g.drawImage(im, im.naturalWidth / 2, im.naturalHeight / 2, 1, 1, 0, 0, 1, 1);
      const p = g.getImageData(0, 0, 1, 1).data;
      out.push(p[0]! + p[1]!);
    }
    return out;
  });
  expect(dark.length).toBeGreaterThanOrEqual(9);
  for (const s of dark) expect(Math.abs(s - 260)).toBeLessThan(15); // red + green is 260 in every row
});

test('scan to PNG', async ({ page }) => {
  await openTool(page, 'scan');
  await upload(page, await bigPhoto(page));
  await radio(page, ui.sc_original).click();
  await radio(page, 'JPG').click();
  const f = await download(page, () => panelButton(page, new RegExp(ui.scDownloadImages.replace(/\W*\{n\}.*/, ''))).click());
  const p = await page.evaluate(async (b64) => {
    const bm = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${b64}`)).blob());
    const g = new OffscreenCanvas(1, 1).getContext('2d')!;
    g.drawImage(bm, bm.width / 2, bm.height / 2, 1, 1, 0, 0, 1, 1);
    return [...g.getImageData(0, 0, 1, 1).data];
  }, f.buffer.toString('base64'));
  expect(Math.abs(p[0]! + p[1]! - 260)).toBeLessThan(15);
});

test('large PDF page to an image', async ({ page }) => {
  const doc = await PDFDocument.create();
  const p = doc.addPage([1684, 2384]);
  p.drawRectangle({ x: 0, y: 0, width: 1684, height: 2384, color: rgb(0.1, 0.6, 0.3) });
  await openTool(page, 'pdf-to-image');
  await upload(page, { name: 'one.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) });
  await radio(page, /300/).click();
  const f = await download(page, () => panelButton(page, fill(ui.downloadPages, { k: 1 })).click());
  const { type, width, height } = await imageInfo(page, f.buffer);
  expect(width * height).toBeLessThanOrEqual(LIMIT);
  expect(width * height).toBeGreaterThan(LIMIT * 0.95);
  const px = await page.evaluate(async ([b64, t]) => {
    const bm = await createImageBitmap(await (await fetch(`data:image/${t};base64,${b64}`)).blob());
    const g = new OffscreenCanvas(1, 1).getContext('2d')!;
    g.drawImage(bm, bm.width / 2, bm.height / 2, 1, 1, 0, 0, 1, 1);
    return [...g.getImageData(0, 0, 1, 1).data].slice(0, 3);
  }, [f.buffer.toString('base64'), type] as const);
  expect(Math.abs(px[1]! - 153)).toBeLessThan(6);
});

test('background removal reads the photo', async ({ page }) => {
  await openTool(page, 'bgremove');
  await upload(page, await bigPhoto(page, true));
  await expect(panelButton(page, ui.download)).toBeEnabled({ timeout: 80_000 });
  const f = await download(page, () => panelButton(page, ui.download).click());
  const cut = await page.evaluate(async (b64) => {
    const bm = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const g = new OffscreenCanvas(bm.width, bm.height).getContext('2d')!;
    g.drawImage(bm, 0, 0);
    const d = g.getImageData(0, 0, bm.width, bm.height).data;
    // The face, in the middle.
    return { size: [bm.width, bm.height], face: [...d.subarray((Math.round(bm.height * 0.43) * bm.width + bm.width / 2) * 4).subarray(0, 4)] };
  }, f.buffer.toString('base64'));
  expect(cut.size[1]).toBe(2048);
  for (const [i, v] of [232, 185, 150, 255].entries()) expect(Math.abs(cut.face[i]! - v), JSON.stringify(cut)).toBeLessThan(15);
});
