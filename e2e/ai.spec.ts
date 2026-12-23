// AI tools. The test page cannot reach Hugging Face or jsDelivr (see helpers.ts), so these also check
// that ONNX Runtime and every model load from the site's own copies. Without WebGPU (headless, CI) the
// models run on the CPU: slower, hence the longer timeouts.
import { button, download, expect, fill, imageInfo, makeImage, openTool, panelButton, radio, test, ui, upload } from './helpers';

test.describe.configure({ timeout: 240_000 });
const AI = { timeout: 180_000 };

test('background removal: cut-out PNG with transparency', async ({ page }) => {
  await openTool(page, 'bgremove');
  await upload(page, await makeImage(page, { w: 480, h: 360, type: 'image/jpeg' }));
  await expect(panelButton(page, ui.download)).toBeEnabled(AI);
  const f = await download(page, () => panelButton(page, ui.download).click());
  const info = await imageInfo(page, f.buffer);
  expect([info.type, info.width, info.height]).toEqual(['png', 480, 360]);
});

test('background removal: "any object" model loads from the site in parts (WebGPU only)', async ({ page }) => {
  await openTool(page, 'bgremove');
  const gpu = await page.evaluate(async () => !!(await (navigator as unknown as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu?.requestAdapter().catch(() => null)));
  test.skip(!gpu, 'needs WebGPU');
  await upload(page, await makeImage(page, { w: 480, h: 360, type: 'image/jpeg' }));
  await expect(panelButton(page, ui.download)).toBeEnabled(AI);
  const parts = new Set<string>();
  page.on('requestfinished', (r) => { if (r.method() === 'GET' && /model_fp16\.onnx\.\d+$/.test(r.url())) parts.add(r.url()); });
  await radio(page, new RegExp(ui.modelGeneral)).click();
  await expect(panelButton(page, ui.download)).toBeDisabled();
  await expect(panelButton(page, ui.download)).toBeEnabled(AI);
  // The 115 MB file is on the site as 7 parts of 16 MiB, joined for transformers.js (partsFetch).
  expect(parts.size).toBe(7);
  // Some GPUs can't run it (shader limits): then the tool falls back to Portrait, as designed.
  await expect(page.getByText(ui.modelFailed)).toBeHidden();
  const f = await download(page, () => panelButton(page, ui.download).click());
  const info = await imageInfo(page, f.buffer);
  expect([info.type, info.width, info.height]).toEqual(['png', 480, 360]);
});

test('object eraser: a painted stroke is filled', async ({ page }) => {
  await openTool(page, 'erase');
  await upload(page, await makeImage(page, { w: 640, h: 480, type: 'image/jpeg' }));
  const stage = page.locator('.er-stage');
  const b = (await stage.boundingBox())!;
  await page.mouse.move(b.x + b.width * 0.5, b.y + b.height * 0.6);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width * 0.8, b.y + b.height * 0.75, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByText(fill(ui.erCount, { n: 1 }))).toBeVisible(AI);
  const f = await download(page, () => panelButton(page, ui.download).click());
  const info = await imageInfo(page, f.buffer);
  expect([info.type, info.width, info.height]).toEqual(['jpeg', 640, 480]);
});

test('upscaler: ×2, and ×4 only with WebGPU', async ({ page }) => {
  await openTool(page, 'upscale');
  await upload(page, await makeImage(page, { w: 96, h: 64 }));
  const gpu = await page.evaluate(async () => !!(await (navigator as unknown as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu?.requestAdapter().catch(() => null)));
  if (!gpu) {
    await expect(radio(page, /×4/)).toBeDisabled();
    await expect(page.getByText(ui.upNoGpu)).toBeVisible();
  }
  await button(page, fill(ui.upStart, { f: 2 })).click();
  await expect(page.locator('.up-after')).toBeVisible(AI);
  // The before/after comparison works from the keyboard too.
  const compare = page.getByRole('slider', { name: ui.upCompare });
  await compare.press('ArrowLeft');
  await expect(compare).toHaveAttribute('aria-valuenow', '45');
  const f = await download(page, () => panelButton(page, fill(ui.upDownload, { f: 2 })).click());
  const info = await imageInfo(page, f.buffer);
  expect([info.width, info.height]).toEqual([192, 128]);
});

test('OCR: reads printed text', async ({ page }) => {
  await openTool(page, 'ocr');
  await upload(page, await makeImage(page, { scene: 'text', w: 900, h: 200, text: 'Hello PicToolkit 2026' }));
  const out = page.getByLabel(ui.ocrText);
  await expect(out).toHaveValue(/Hello\s*PicToolkit\s*2026/i, AI);
});

test('ID photo: from an uploaded photo', async ({ page }) => {
  await openTool(page, 'id-photo');
  await upload(page, await makeImage(page, { w: 600, h: 800, type: 'image/jpeg' }));
  await expect(panelButton(page, ui.downloadPhoto)).toBeEnabled(AI);
  const f = await download(page, () => panelButton(page, ui.downloadPhoto).click());
  expect((await imageInfo(page, f.buffer)).type).toBe('jpeg');

  // Online sign-up preset: exact pixels, under the size limit; a tight limit lowers the quality to fit.
  await page.locator('#idspec').selectOption('web-295x413-200k');
  const web = await download(page, () => panelButton(page, ui.downloadPhoto).click());
  expect(web.name).toBe('id-photo-295x413px.jpg');
  expect(await imageInfo(page, web.buffer)).toMatchObject({ type: 'jpeg', width: 295, height: 413 });
  expect(web.buffer.length).toBeLessThanOrEqual(200 * 1024);
  await page.getByRole('spinbutton', { name: ui.idKbMax }).fill('6');
  const tight = await download(page, () => panelButton(page, ui.downloadPhoto).click());
  expect(tight.buffer.length).toBeLessThanOrEqual(6 * 1024);
  expect(tight.buffer.length).toBeLessThan(web.buffer.length);
  await expect(page.locator('aside.panel [role=status]')).toContainText('295×413');

  // Custom size in pixels.
  await page.locator('#idspec').selectOption('custom');
  await radio(page, ui.idUnitPx).click();
  await page.getByRole('spinbutton', { name: ui.widthPx }).fill('144');
  await page.getByRole('spinbutton', { name: ui.heightPx }).fill('192');
  await page.getByRole('spinbutton', { name: ui.idKbMax }).fill('');
  const px = await download(page, () => panelButton(page, ui.downloadPhoto).click());
  expect(await imageInfo(page, px.buffer)).toMatchObject({ width: 144, height: 192 });
});
