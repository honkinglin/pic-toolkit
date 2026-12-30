// Video → GIF: an MP4 (H.264) and a browser recording (WebM without a duration) become GIFs.
import { decompressFrames, parseGIF } from 'gifuct-js';
import { button, download, expect, fill, fixture, linuxWebkit, openTool, panelButton, radio, test, ui, upload } from './helpers';

test('video to GIF: an MP4 clip, trimmed, at a set frame rate, size and speed', async ({ page, browserName }) => {
  test.skip(linuxWebkit(browserName), 'the picture stays on one frame when seeking');
  await openTool(page, 'video-to-gif');
  await upload(page, fixture('clip.mp4', 'video/mp4')); // 2 s, 320×180
  await expect(page.getByText(fill(ui.vgLength, { s: '2.0', f: 'GIF' }))).toBeVisible();
  // Not enlarged: sizes over the video's 320 px are off.
  await expect(radio(page, '480')).toBeDisabled();
  await expect(radio(page, '320')).toBeEnabled();
  await page.locator('#vs').fill('0.5');
  await radio(page, '10').click();
  await radio(page, '240').click();
  await radio(page, '1×').click();
  await expect(page.getByText(fill(ui.gfInfo, { w: 240, h: 135, n: 15, s: '1.5' }))).toBeVisible();
  await button(page, fill(ui.vgMake, { f: 'GIF' })).click();
  const f = await download(page, () => panelButton(page, fill(ui.gfDownload, { f: 'GIF' })).click());
  expect(f.name).toBe('clip.gif');
  const gif = parseGIF(new Uint8Array(f.buffer).buffer);
  const frames = decompressFrames(gif, true);
  expect([gif.lsd.width, gif.lsd.height, frames.length]).toEqual([240, 135, 15]);
  expect(frames.every((fr) => fr.delay === 100)).toBe(true);
  // The test pattern moves: the frames are different moments, not one frame repeated.
  expect(Buffer.from(frames[0]!.patch).equals(Buffer.from(frames[14]!.patch))).toBe(false);

  // Twice as fast: half the frames for the same part of the video.
  await radio(page, '2×').click();
  await expect(page.getByText(fill(ui.gfInfo, { w: 240, h: 135, n: 7, s: '0.7' }))).toBeVisible();
});

test("video to GIF: a WebM recorded in the browser (no stored duration), and a file it can't play", async ({ page, browserName }) => {
  test.skip(linuxWebkit(browserName), 'no MediaRecorder');
  await openTool(page, 'video-to-gif');
  const webm = await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 160; c.height = 120;
    const g = c.getContext('2d')!;
    const rec = new MediaRecorder(c.captureStream(30), { mimeType: 'video/webm' });
    const parts: Blob[] = [];
    rec.ondataavailable = (e) => parts.push(e.data);
    const stopped = new Promise((r) => (rec.onstop = r));
    rec.start();
    const t0 = performance.now();
    while (performance.now() - t0 < 1500) {
      g.fillStyle = `hsl(${(performance.now() - t0) / 4} 80% 50%)`; g.fillRect(0, 0, 160, 120);
      await new Promise((r) => requestAnimationFrame(r));
    }
    rec.stop();
    await stopped;
    const b = new Uint8Array(await new Blob(parts).arrayBuffer());
    let s = ''; b.forEach((x) => (s += String.fromCharCode(x)));
    return btoa(s);
  });
  await upload(page, { name: 'recording.webm', mimeType: 'video/webm', buffer: Buffer.from(webm, 'base64') });
  await expect(page.locator('#ve')).toBeVisible();
  const end = Number(await page.locator('#ve').inputValue());
  expect(end).toBeGreaterThan(1);
  expect(end).toBeLessThan(2.5);
  await button(page, fill(ui.vgMake, { f: 'GIF' })).click();
  const f = await download(page, () => panelButton(page, fill(ui.gfDownload, { f: 'GIF' })).click());
  expect(f.name).toBe('recording.gif');

  // Not a video the browser can play: says so.
  await upload(page, { name: 'broken.mp4', mimeType: 'video/mp4', buffer: Buffer.from('not a video') });
  await expect(page.getByRole('alert')).toHaveText(ui.vgCantPlay);
});
