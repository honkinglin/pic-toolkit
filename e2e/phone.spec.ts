// What phones need: big camera photos, pages that fit the screen, fields that don't make Safari zoom in.
import { devices } from '@playwright/test';
import { button, download, expect, makeImage, openTool, panelButton, radio, test, ui, upload } from './helpers';

test('a 24-megapixel photo is complete, from the first row to the last', async ({ page }) => {
  await openTool(page, 'compress');
  // Larger than one canvas may be on iPhones up to iOS 17, so it is read in strips (codec.ts): a color per row block.
  const W = 4284, H = 5712, rows = 24;
  const b64 = await page.evaluate(async ([W, H, rows]) => {
    const c = new OffscreenCanvas(W!, H!), g = c.getContext('2d')!;
    for (let i = 0; i < rows!; i++) { g.fillStyle = `rgb(${i * 10},${240 - i * 10},${(i % 3) * 100})`; g.fillRect(0, (i * H!) / rows!, W!, H! / rows!); }
    const u = new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.95 })).arrayBuffer());
    let s = ''; for (const b of u) s += String.fromCharCode(b);
    return btoa(s);
  }, [W, H, rows]);
  await upload(page, { name: 'big.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(b64, 'base64') });
  await radio(page, 'JPG').click();
  await button(page, ui.runCompress).click();
  const f = await download(page, () => panelButton(page, ui.download).click());
  const off = await page.evaluate(async ([b64, rows]) => {
    const bm = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${b64}`)).blob());
    const g = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })!;
    let worst = 0;
    // Near the top and the bottom of every block, at the right edge.
    for (let i = 0; i < +rows!; i++) for (const at of [0.1, 0.9]) {
      g.drawImage(bm, bm.width - 20, Math.floor(((i + at) * bm.height) / +rows!), 1, 1, 0, 0, 1, 1);
      const p = g.getImageData(0, 0, 1, 1).data;
      worst = Math.max(worst, Math.abs(p[0]! - i * 10), Math.abs(p[1]! - (240 - i * 10)), Math.abs(p[2]! - (i % 3) * 100));
    }
    return { worst, size: [bm.width, bm.height] };
  }, [f.buffer.toString('base64'), String(rows)] as const);
  expect(off.size).toEqual([W, H]);
  expect(off.worst).toBeLessThan(8);
});

const { defaultBrowserType: _, ...iphone } = devices['iPhone 15']!;
test.describe('on a phone', () => {
  test.use(iphone);
  for (const group of [
    ['compress', 'convert', 'resize', 'crop', 'watermark', 'merge', 'collage', 'long-screenshot', 'grid', 'annotate'], ['beautify', 'filters', 'color', 'exif', 'redact', 'erase', 'compare', 'icons'],
    ['pdf', 'scan', 'image-pack', 'base64', 'svg-optimizer', 'vectorize', 'id-photo', 'ocr'],
  ]) test(`fits the screen, no zoom on fields: ${group.join(', ')}`, async ({ page }) => {
    for (const id of group) {
      await openTool(page, id);
      await upload(page, await makeImage(page, { w: 1200, h: 900 }));
      await page.waitForTimeout(700); // the tool lays itself out around the picture
      const r = await page.evaluate(() => ({
        over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        small: [...document.querySelectorAll<HTMLElement>('input:not([type=range],[type=checkbox],[type=radio],[type=file],[type=color]), select, textarea')]
          .filter((e) => e.offsetParent && parseFloat(getComputedStyle(e).fontSize) < 16).map((e) => e.outerHTML.slice(0, 80)),
      }));
      expect(r, id).toEqual({ over: 0, small: [] });
    }
  });
});
