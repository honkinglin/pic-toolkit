import type { Page } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
// AI tools. The test page cannot reach Hugging Face or jsDelivr (see helpers.ts), so these also check
// that ONNX Runtime and every model load from the site's own copies. Without WebGPU (headless, CI) the
// models run on the CPU: slower, hence the longer timeouts.
import { button, download, expect, fill, imageInfo, linuxWebkit, makeImage, openTool, panelButton, radio, test, ui, upload } from './helpers';

test.describe.configure({ timeout: 240_000 });
const AI = { timeout: 180_000 };

test('background removal: cut-out PNG with transparency', async ({ page }) => {
  await openTool(page, 'bgremove');
  await upload(page, await makeImage(page, { w: 480, h: 360, type: 'image/jpeg' }));
  await expect(panelButton(page, ui.download)).toBeEnabled(AI);
  // The result over the original, on the chosen background.
  await expect(page.getByRole('slider', { name: ui.cmpSlider })).toHaveAttribute('aria-valuenow', '25');
  await radio(page, ui.black).click();
  await expect(page.locator('.cmp-b')).toHaveCSS('background-color', 'rgb(0, 0, 0)');
  await radio(page, ui.transparent).click();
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
  await expect(page.locator('.cmp-b canvas')).toBeVisible(AI);
  // The before/after comparison works from the keyboard too.
  const compare = page.getByRole('slider', { name: ui.cmpSlider });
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

/** A drawn face, good enough for the face detector, so no real person's photo is needed. */
async function drawnFace(page: Page, tilt = 0, wall = '#b9c4d0') {
  const b64 = await page.evaluate(({ tilt, wall }) => {
    const c = document.createElement('canvas'); c.width = 900; c.height = 1200; const g = c.getContext('2d')!;
    const e = (x: number, y: number, rx: number, ry: number, f: string | CanvasGradient) => { g.fillStyle = f; g.beginPath();
      g.ellipse(x, y, rx, ry, 0, 0, 7); g.fill(); };
    g.fillStyle = wall; g.fillRect(0, 0, 900, 1200);
    e(450, 1180, 360, 330, '#26324d'); g.fillStyle = '#c98f70'; g.fillRect(375, 700, 150, 190);
    // The head, tilted around the neck.
    g.translate(450, 760); g.rotate((tilt * Math.PI) / 180); g.translate(-450, -760);
    e(450, 455, 205, 260, '#2a1c14');
    const s = g.createRadialGradient(450, 520, 40, 450, 540, 260); s.addColorStop(0, '#f0c3a4'); s.addColorStop(1, '#d69c7b'); e(450, 540, 175, 235, s);
    for (const x of [375, 525]) { e(x, 505, 34, 15, '#fff'); e(x, 505, 14, 14, '#4a3020'); e(x, 505, 6, 6, '#000'); g.strokeStyle = '#2a1c14'; g.lineWidth = 11; g.beginPath(); g.moveTo(x - 42, 463); g.quadraticCurveTo(x, 445, x + 42, 463); g.stroke(); g.lineWidth = 4; g.beginPath();
      g.ellipse(x, 505, 36, 17, 0, Math.PI, 0); g.stroke(); }
    g.strokeStyle = '#a86b4e'; g.lineWidth = 6; g.beginPath(); g.moveTo(440, 515); g.quadraticCurveTo(425, 590, 420, 605); g.quadraticCurveTo(450, 628, 480, 605); g.stroke();
    e(450, 672, 58, 15, '#b5564e'); g.strokeStyle = '#7a302c'; g.lineWidth = 4; g.beginPath(); g.moveTo(392, 672); g.lineTo(508, 672); g.stroke();
    return c.toDataURL('image/png').split(',')[1]!;
  }, { tilt, wall });
  return { name: 'face.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') };
}

test('ID photo check: passes a straight face, notices bad framing, background and a tilted head', async ({ page }) => {
  await openTool(page, 'id-photo');
  await upload(page, await drawnFace(page));
  const failed = page.locator('.id-checks li[data-ok=false]');
  const ids = () => failed.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.check));
  await expect(page.locator('.id-checks')).toContainText(ui.idCheckAll, AI);

  // The Chinese passport size has published limits; it also sets the white background it needs.
  await page.locator('#idspec').selectOption('cn-passport');
  await expect(page.locator('.id-checks')).toContainText('required 28–33 mm');
  await expect(failed).toHaveCount(0);
  await radio(page, ui.bgRed).click();
  await expect.poll(ids).toEqual(['bg']);
  await radio(page, ui.white).click();
  await page.locator('.id-photo canvas').focus();
  for (let i = 0; i < 8; i++) await page.keyboard.press('ArrowRight');
  await expect.poll(ids).toEqual(['centre']);
  await button(page, ui.idReframe).click();
  await expect(failed).toHaveCount(0);

  // US rules include the eye line.
  await page.locator('#idspec').selectOption('us-2x2');
  await expect(page.locator('.id-checks li[data-check=eyes][data-ok=true]')).toBeVisible();

  await button(page, ui.changeImage).click();
  await upload(page, await drawnFace(page, 10));
  await expect(page.locator('.id-checks li[data-check=tilt][data-ok=false]')).toBeVisible(AI);

  // One click turns it back; framing follows, and "Reset" undoes it.
  await button(page, ui.idStraighten).click();
  await expect(failed).toHaveCount(0);
  const turned = Number(await page.locator('#idturn').inputValue());
  expect(turned).toBeGreaterThan(-12);
  expect(turned).toBeLessThan(-8);
  await button(page, ui.reset).click();
  await expect.poll(ids).toContain('tilt');

  // Light from one side.
  await button(page, ui.changeImage).click();
  const face = await drawnFace(page);
  const b64 = await page.evaluate(async (src) => {
    const im = await createImageBitmap(await (await fetch(`data:image/png;base64,${src}`)).blob());
    const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
    const g = c.getContext('2d')!; g.drawImage(im, 0, 0);
    const s = g.createLinearGradient(380, 0, 520, 0); s.addColorStop(0, '#0000'); s.addColorStop(1, '#0009');
    g.fillStyle = s; g.fillRect(0, 0, c.width, c.height);
    return c.toDataURL('image/png').split(',')[1]!;
  }, face.buffer.toString('base64'));
  await upload(page, { ...face, name: 'side.png', buffer: Buffer.from(b64, 'base64') });
  await expect(page.locator('.id-checks li[data-check=even][data-ok=false]')).toContainText(ui.idfix_even, AI);
});

test('ID photo print sheet: two sizes on one page, cutting guides, PDF', async ({ page }) => {
  await openTool(page, 'id-photo');
  await upload(page, await drawnFace(page));
  await expect(page.locator('.id-checks')).toContainText(ui.idCheckAll, AI);
  const get = (n: number) => download(page, () => button(page, fill(ui.downloadSheet, { n })).click());

  // One size, as before: 12 one-inch photos.
  expect((await get(12)).name).toBe('id-photo-25x35mm-6in-x12.jpg');

  // Other photo paper, at 300 DPI.
  for (const [paper, id, n, width, height] of [[ui.sheet5in, '5in', 9, 1050, 1500], [ui.sheet7in, '7in', 18, 2100, 1500]] as const) {
    await radio(page, paper).click();
    const f = await get(n);
    expect(f.name).toBe(`id-photo-25x35mm-${id}-x${n}.jpg`);
    expect(await imageInfo(page, f.buffer)).toMatchObject({ type: 'jpeg', width, height });
  }
  await radio(page, ui.sheet6in).click();

  await page.locator('#idmix').selectOption('cn-2in');
  await expect(page.locator('.id-sheet figcaption')).toContainText(`5 × ${ui['spec.cn-1in']} + 4 × ${ui['spec.cn-2in']}`);
  await radio(page, ui.idCutMarks).click();
  const jpg = await get(9);
  expect(jpg.name).toBe('id-photo-25x35mm+35x49mm-6in-x9.jpg');
  expect(await imageInfo(page, jpg.buffer)).toMatchObject({ type: 'jpeg', width: 1800, height: 1200 });

  await radio(page, 'PDF').click();
  const pdf = await get(9);
  expect(pdf.name).toBe('id-photo-25x35mm+35x49mm-6in-x9.pdf');
  const doc = await PDFDocument.load(pdf.buffer);
  expect(doc.getPage(0).getSize()).toEqual({ width: 432, height: 288 });

  // Choosing the second size as the first leaves one size; sizes too big for the paper say so.
  await page.locator('#idspec').selectOption('cn-2in');
  await expect(page.locator('#idmix')).toHaveValue('');
  await page.locator('#idspec').selectOption('ca-50x70');
  await page.locator('#idmix').selectOption('us-2x2');
  // The US size asks for a white background; the note goes once it has one.
  await expect(page.locator('#idmix ~ .hint.bad')).toContainText(ui.idck_bg);
  await radio(page, ui.white).click();
  await expect(page.locator('#idmix ~ .hint.bad')).toHaveCount(0);
  await page.locator('#idspec').selectOption('custom');
  await page.getByRole('spinbutton', { name: ui.widthMm }).fill('90');
  await page.getByRole('spinbutton', { name: ui.heightMm }).fill('110');
  await expect(page.getByText(ui.idMixNoFit)).toBeVisible();
  await radio(page, ui.sheet5in).click();
  await expect(page.getByText(ui.sheetNone)).toBeVisible();
  await expect(page.getByText(ui.idMixNoFit)).toHaveCount(0);
});

/** Opens the ID photo camera on a simulated front camera; `show` puts the drawn face in it, `move` moves it. */
async function fakeCamera(page: Page) {
  await page.addInitScript(() => {
    const cam = { x: 0, y: 0, size: 1, tilt: 0, shade: 0, closed: 0, img: null as ImageBitmap | null };
    const c = document.createElement('canvas'); c.width = 1080; c.height = 1440; const g = c.getContext('2d')!;
    setInterval(() => {
      g.resetTransform(); g.fillStyle = '#b9c4d0'; g.fillRect(0, 0, 1080, 1440);
      if (cam.img) {
        g.translate(540 + cam.x * 1080, 640 + cam.y * 1440); g.rotate((cam.tilt * Math.PI) / 180); g.scale(cam.size * 1.2, cam.size * 1.2);
        g.drawImage(cam.img, -450, -533);
        // Closed eyes: skin over them, and a line where the lids meet.
        if (cam.closed) for (const x of [-75, 75]) {
          g.fillStyle = '#ecbd9d'; g.beginPath(); g.ellipse(x, -28, 40, 22, 0, 0, 7); g.fill();
          g.strokeStyle = '#2a1c14'; g.lineWidth = 5; g.beginPath(); g.moveTo(x - 34, -18); g.quadraticCurveTo(x, -8, x + 34, -18); g.stroke();
        }
      }
      g.resetTransform(); g.fillStyle = `rgba(0,0,0,${cam.shade})`; g.fillRect(0, 0, 1080, 1440);
    }, 50);
    Object.assign(window, { cam });
    MediaDevices.prototype.getUserMedia = async () => c.captureStream(20);
  });
  await openTool(page, 'id-photo');
  await page.getByRole('button', { name: ui.idTakePhoto }).click();
  const face = await drawnFace(page);
  return {
    hint: page.locator('.cam-live'),
    move: (v: Record<string, number>) => page.evaluate((v) => { Object.assign((window as any).cam, { x: 0, y: 0, size: 1, tilt: 0, shade: 0, closed: 0 }, v); }, v),
    show: () => page.evaluate(async (b64) => { (window as any).cam.img = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob()); }, face.buffer.toString('base64')),
  };
}

test('ID photo camera: hints follow the face, then the photo is taken and checked', async ({ page, browserName }) => {
  test.skip(linuxWebkit(browserName), 'the camera picture often stays on one frame');
  const { hint, move, show } = await fakeCamera(page);
  await expect(hint).toHaveText(ui.camNoFace, AI);
  await show();
  await expect(hint).toHaveText(ui.camGood);
  for (const [v, text] of [
    [{ size: 0.6 }, ui.camCloser], [{ size: 1.5 }, ui.camBack],
    // The preview is mirrored: a face on the left of the camera picture is on the right of the screen.
    [{ x: -0.16 }, ui.camLeft], [{ x: 0.16 }, ui.camRight], [{ y: 0.12 }, ui.camUp], [{ y: -0.12 }, ui.camDown],
    [{ tilt: 10 }, ui.camTilt], [{ shade: 0.8 }, ui.camDark], [{}, ui.camGood],
  ] as const) {
    await move(v);
    await expect(hint, JSON.stringify(v)).toHaveText(text);
  }

  await button(page, ui.camTimer).click(); // off
  await button(page, ui.camCapture).click();
  await expect(page.locator('.id-checks')).toContainText(ui.idCheckAll, AI);
});

test('ID photo camera: automatic shot waits for the face, stops when it moves or on a tap', async ({ page, browserName }) => {
  test.skip(linuxWebkit(browserName), 'the camera picture often stays on one frame');
  const { hint, move, show } = await fakeCamera(page);
  const count = page.locator('.cam-count'), auto = button(page, ui.camAuto);
  await expect(auto).toHaveAttribute('aria-pressed', 'false'); // off unless asked for
  await auto.click();
  await expect(hint).toHaveText(ui.camNoFace, AI);
  await show();
  await expect(hint).toHaveText(ui.camHold);
  await expect(count).toBeVisible();
  // Moving away stops the countdown.
  await move({ x: 0.2 });
  await expect(hint).toHaveText(ui.camRight);
  await expect(count).toHaveCount(0);
  // So does the shutter, until the person has moved and is back.
  await move({});
  await expect(count).toBeVisible();
  await button(page, ui.cancel).click();
  await page.waitForTimeout(1800);
  await expect(count).toHaveCount(0);
  await expect(hint).toHaveText(ui.camHold);
  await move({ size: 0.6 });
  await expect(hint).toHaveText(ui.camCloser);
  await move({});
  // Eyes closed when the countdown ends: the shot waits until they are open.
  await expect(count).toBeVisible();
  await move({ closed: 1 });
  await expect(count).toHaveCount(0);
  await expect(page.locator('.cam')).toBeVisible();
  await move({});
  await expect(page.locator('.id-checks')).toContainText(ui.idCheckAll, AI);
});

test('background removal leaves no rim of the old background', async ({ page }) => {
  await openTool(page, 'bgremove');
  await upload(page, await drawnFace(page, 0, '#2fae4e'));
  await expect(panelButton(page, ui.download)).toBeEnabled(AI);
  const f = await download(page, () => panelButton(page, ui.download).click());
  // Greenness of the half-transparent pixels, weighted by how visible they are. Nothing in the person is green.
  const green = await page.evaluate(async (b64) => {
    const im = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const g = new OffscreenCanvas(im.width, im.height).getContext('2d')!; g.drawImage(im, 0, 0);
    const d = g.getImageData(0, 0, im.width, im.height).data;
    let s = 0, n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3]! > 25 && d[i + 3]! < 230) { s += Math.max(0, d[i + 1]! - Math.max(d[i]!, d[i + 2]!)) * d[i + 3]!; n += d[i + 3]!; }
    return s / Math.max(1, n);
  }, f.buffer.toString('base64'));
  expect(green).toBeLessThan(8);
});
