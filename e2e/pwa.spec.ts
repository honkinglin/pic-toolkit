// Offline: the service worker caches every page and the app shell on the first visit, and the codecs
// when asked (installed app). Then pages that were never opened load, and a conversion runs, offline.
import { button, download, expect, imageInfo, makeImage, openTool, panelButton, radio, test, ui, upload } from './helpers';

test.use({ serviceWorkers: 'allow' });

test('pages open and images convert offline', async ({ page, context }) => {
  await page.goto('/zh');
  // Installed and controlling this page (install only finishes once pages and shell are cached).
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 60_000 });
  await context.setOffline(true);
  await page.goto('/zh/heic-to-jpg'); // control: offline before cache-all, pages already work
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('HEIC 转 JPG');
  await context.setOffline(false);
  const cached = await page.evaluate(async () => {
    const r = await navigator.serviceWorker.ready;
    const reply = new Promise((res) => navigator.serviceWorker.addEventListener('message', (e) => res(e.data)));
    r.active!.postMessage({ type: 'cache-all' });
    return reply;
  });
  expect(cached).toEqual({ type: 'cache-all', ok: true });

  await context.setOffline(true);
  // Never visited online: served from the cache.
  await page.goto('/zh/heic-to-jpg');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('HEIC 转 JPG');
  await page.goto('/crop?x=1'); // query strings still find the page
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Crop & Rotate');

  await openTool(page, 'convert');
  await upload(page, await makeImage(page, { w: 320, h: 240, name: 'offline.png' }));
  await radio(page, 'WebP').click();
  await button(page, ui.runConvert).click();
  const f = await download(page, () => panelButton(page, ui.download).click());
  expect((await imageInfo(page, f.buffer)).type).toBe('webp');
  expect(await page.evaluate(() => fetch('/robots.txt').then(() => 'online', () => 'offline'))).toBe('offline');
  await context.setOffline(false);
});

test('an AI tool used once works offline (cached models answer the host probes)', async ({ page, context }) => {
  const AI = { timeout: 90_000 };
  await page.goto('/id-photo');
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 60_000 });
  await openTool(page, 'id-photo');
  await upload(page, await makeImage(page, { w: 600, h: 800, type: 'image/jpeg' }));
  await expect(panelButton(page, ui.downloadPhoto)).toBeEnabled(AI);

  await context.setOffline(true);
  await openTool(page, 'id-photo');
  await upload(page, await makeImage(page, { w: 600, h: 800, type: 'image/jpeg', hue: 200 }));
  await expect(panelButton(page, ui.downloadPhoto)).toBeEnabled(AI);
  const f = await download(page, () => panelButton(page, ui.downloadPhoto).click());
  expect((await imageInfo(page, f.buffer)).type).toBe('jpeg');
  await context.setOffline(false);
});

test('first visit says the site works offline; a page from an older build offers to reload', async ({ page }) => {
  const toast = page.locator('#toast');
  await page.goto('/');
  await expect(toast).toContainText('Ready to work offline', { timeout: 60_000 });
  await expect(toast.getByRole('button', { name: 'Reload' })).toBeHidden();
  await page.reload();
  await page.waitForTimeout(1000);
  await expect(toast).toBeHidden(); // said once

  // A new build's worker took over and this page's files aren't in it (a tab left open over a deploy).
  // Playwright can't serve the browser a changed sw.js, so its message is replayed with an empty file list.
  await page.evaluate(() => navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'activated', full: true, shell: [] } })));
  await expect(toast).toContainText('A new version of PicToolkit is available', { timeout: 60_000 });
  await toast.getByRole('button', { name: 'Reload' }).click();
  await page.waitForLoadState();
  await expect(toast).toBeHidden();
});
