// Animated GIF ⇄ WebP. Results are read back with the browser's own ImageDecoder, not the site's code.
import type { Page } from '@playwright/test';
import gifenc from 'gifenc';
import { parseAnimatedWebp } from '../src/core/webp-anim';
import { button, download, expect, fill, fixture, linuxWebkit, openTool, panelButton, radio, test, ui, upload } from './helpers';
const { GIFEncoder } = gifenc; // CommonJS in Node

const W = 120, H = 80, N = 6;
/** A red dot moving over blue (or nothing), 6 frames of 40, 80, … 240 ms, played `plays` times. */
function dotGif(clear: boolean, repeat: number) {
  const enc = GIFEncoder();
  for (let i = 0; i < N; i++) {
    const idx = new Uint8Array(W * H);
    for (let y = 30; y < 50; y++) for (let x = 10 + i * 15; x < 30 + i * 15; x++) idx[y * W + x] = 1;
    enc.writeFrame(idx, W, H, { palette: [[20, 60, 200], [220, 30, 30]], delay: 40 * (i + 1), repeat, ...(clear ? { transparent: true, transparentIndex: 0, dispose: 2 } : {}) });
  }
  enc.finish();
  return { name: 'dot.gif', mimeType: 'image/gif', buffer: Buffer.from(enc.bytes()) };
}

/** Frame times, repeats, and the pixels at the dot's place in this frame and the one before. */
const read = (page: Page, buffer: Buffer, type: string) => page.evaluate(async ({ b64, type }) => {
  const data = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const dec = new (window as any).ImageDecoder({ data, type });
  await dec.tracks.ready; await dec.completed;
  const t = dec.tracks.selectedTrack, frames = [];
  for (let i = 0; i < t.frameCount; i++) {
    const { image } = await dec.decode({ frameIndex: i });
    const g = new OffscreenCanvas(image.displayWidth, image.displayHeight).getContext('2d')!;
    g.drawImage(image, 0, 0);
    const at = (k: number) => [...g.getImageData(Math.round((20 + k * 15) * image.displayWidth / 120), Math.round(image.displayHeight / 2), 1, 1).data];
    frames.push({ ms: Math.round(image.duration / 1000), w: image.displayWidth, h: image.displayHeight, dot: at(i), old: i > 1 ? at(i - 2) : null });
    image.close();
  }
  return { repeats: t.repetitionCount, frames };
}, { b64: buffer.toString('base64'), type });

for (const clear of [false, true]) test(`GIF to WebP and back keeps every frame, its time, repeats${clear ? ' and transparency' : ''}`, async ({ page, browserName }) => {
  // Played once and repeated twice; WebKit reports the plays where Chrome reports the repeats.
  const repeats = browserName === 'webkit' ? 3 : 2;
  const check = (r: Awaited<ReturnType<typeof read>>) => {
    expect(r.frames.map((f) => f.ms)).toEqual([40, 80, 120, 160, 200, 240]);
    expect(r.repeats).toBe(repeats);
    for (const f of r.frames) {
      expect(f.dot[0]).toBeGreaterThan(200); expect(f.dot[2]).toBeLessThan(60); expect(f.dot[3]).toBe(255);
      if (f.old) { if (clear) expect(f.old[3]).toBe(0); else expect(f.old[2]).toBeGreaterThan(180); }
    }
  };
  const gif = dotGif(clear, 2);
  await openTool(page, 'gif-to-webp');
  await upload(page, gif);
  await button(page, ui.runConvert).click();
  const webp = await download(page, () => panelButton(page, ui.download).click());
  expect(webp.name).toBe('dot.webp');
  expect(parseAnimatedWebp(webp.buffer).plays).toBe(3);
  check(await read(page, webp.buffer, 'image/webp'));
  expect(webp.buffer.length).toBeLessThan(gif.buffer.length);

  await openTool(page, 'webp-to-gif');
  await upload(page, { name: 'dot.webp', mimeType: 'image/webp', buffer: webp.buffer });
  await button(page, ui.runConvert).click();
  const back = await download(page, () => panelButton(page, ui.download).click());
  expect(back.name).toBe('dot.gif');
  expect(back.buffer.readUInt16LE(back.buffer.indexOf('NETSCAPE2.0') + 13)).toBe(2);
  check(await read(page, back.buffer, 'image/gif'));

  // Still formats say that only the first frame is used.
  await expect(page.getByText(ui.animFirst)).toBeHidden();
  await radio(page, 'PNG').click();
  await expect(page.getByText(ui.animFirst)).toBeVisible();
});

test('resizing, a size limit and the GIF tool keep WebP animated', async ({ page }) => {
  await openTool(page, 'resize');
  await upload(page, dotGif(false, 0));
  await radio(page, 'WebP').click();
  await page.getByLabel(ui.width).fill('60');
  await button(page, ui.runResize).click();
  const small = await download(page, () => panelButton(page, ui.download).click());
  const r = await read(page, small.buffer, 'image/webp');
  expect([r.frames.length, r.frames[0]!.w, r.frames[0]!.h]).toEqual([6, 60, 40]);

  // A noisy animation, compressed to a limit.
  const noise = GIFEncoder(), pal = Array.from({ length: 256 }, (_, i) => [i, (i * 7) % 256, 255 - i]);
  for (let i = 0; i < 4; i++) noise.writeFrame(Uint8Array.from({ length: 200 * 200 }, (_, k) => (k * 7919 + i * 104729 + ((k * k) >> 5)) % 256), 200, 200, { palette: pal, delay: 100, repeat: 0 });
  noise.finish();
  await openTool(page, 'compress');
  await upload(page, { name: 'noise.gif', mimeType: 'image/gif', buffer: Buffer.from(noise.bytes()) });
  await radio(page, 'WebP').click();
  await radio(page, ui.bySize).click();
  await page.locator('#ms').fill('30');
  await button(page, ui.runCompress).click();
  const fit = await download(page, () => panelButton(page, ui.download).click());
  expect(fit.buffer.length).toBeLessThanOrEqual(30 * 1024);
  expect((await read(page, fit.buffer, 'image/webp')).frames.length).toBe(4);

  // The GIF tool opens animated WebP files and splits them.
  await openTool(page, 'gif');
  await radio(page, ui.gf_split).click();
  await upload(page, { name: 'small.webp', mimeType: 'image/webp', buffer: small.buffer });
  await expect(page.locator('.gf-frame')).toHaveCount(6);
  await radio(page, ui.gf_compress).click();
  await radio(page, 'WebP').click();
  const again = await download(page, () => panelButton(page, fill(ui.gfDownload, { f: 'WebP' })).click());
  expect(again.name).toBe('small-small.webp');
  expect((await read(page, again.buffer, 'image/webp')).frames.length).toBe(6);
});

test('MP4 to WebP: preselected, every frame', async ({ page, browserName }) => {
  test.skip(linuxWebkit(browserName), 'the picture stays on one frame when seeking');
  await openTool(page, 'mp4-to-webp');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('MP4 to WebP');
  await upload(page, fixture('clip.mp4', 'video/mp4')); // 2 s, 320×180
  await button(page, fill(ui.vgMake, { f: 'WebP' })).click();
  const f = await download(page, () => panelButton(page, fill(ui.gfDownload, { f: 'WebP' })).click());
  expect(f.name).toBe('clip.webp');
  const r = await read(page, f.buffer, 'image/webp');
  expect([r.frames.length, r.frames[0]!.w, r.frames[0]!.h]).toEqual([20, 320, 180]);
});

test('video to WebP: no frame repeats the one before', async ({ page, browserName }) => {
  test.skip(linuxWebkit(browserName), 'the picture stays on one frame when seeking');
  await openTool(page, 'mp4-to-webp');
  await upload(page, fixture('clip.mp4', 'video/mp4')); // 30 fps, every frame is different
  await radio(page, '20').click();
  // Identical frames are merged in WebP, so a repeated one shows in the count. WebKit drew the previous
  // frame now and then on a busy machine. At half speed the clip has 60 pictures for 80 frames.
  for (const [speed, n] of [['0.5×', 60], ['1×', 40], ['0.5×', 60], ['1×', 40]] as const) {
    await radio(page, speed).click();
    await button(page, fill(ui.vgMake, { f: 'WebP' })).click();
    const f = await download(page, () => panelButton(page, fill(ui.gfDownload, { f: 'WebP' })).click());
    expect(parseAnimatedWebp(f.buffer).frames.length).toBe(n);
  }
});

test('the compressor’s Auto format keeps the animation', async ({ page }) => {
  await openTool(page, 'compress');
  const src = dotGif(false, 0);
  await upload(page, src);
  await radio(page, ui.autoFormat).click();
  await button(page, ui.runCompress).click();
  const f = await download(page, () => panelButton(page, ui.download).click());
  const r = await read(page, f.buffer, f.name.endsWith('.gif') ? 'image/gif' : 'image/webp'); // the GIF itself, if that is smaller
  expect(r.frames).toHaveLength(6);
  expect(f.buffer.length).toBeLessThanOrEqual(src.buffer.length);
});
