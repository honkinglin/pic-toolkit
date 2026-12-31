// Getting images in (paste, the paste button) and settings that stay between visits.
import { clipboard, expect, linuxWebkit, makeImage, openTool, radio, test, ui, upload, type FileArg } from './helpers';
import type { Page } from '@playwright/test';

const files = (page: Page) => page.locator('ul.files > li');

/** Paste `f` as the browser does for Ctrl+V / ⌘V on the page. */
const pasteFile = (page: Page, f: FileArg) => page.evaluate(({ b64, name, type }) => {
  const dt = new DataTransfer();
  dt.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], name, { type }));
  document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
}, { b64: f.buffer.toString('base64'), name: f.name, type: f.mimeType });

test('Ctrl+V adds the pasted image once, also while a second drop zone is shown', async ({ page }) => {
  await openTool(page, 'convert');
  const img = await makeImage(page, { w: 64, h: 48, name: 'pasted.png' });
  await pasteFile(page, img);
  await expect(files(page)).toHaveCount(1);
  await pasteFile(page, img); // now the "Add more" zone is the one listening
  await expect(files(page)).toHaveCount(2);
});

test('the paste button reads an image from the clipboard', async ({ page, context, baseURL, browserName }) => {
  test.skip(linuxWebkit(browserName), 'images do not survive the clipboard');
  await context.grantPermissions(clipboard(browserName), { origin: baseURL });
  await openTool(page, 'compress');
  const pasteButton = page.locator('.drop').getByRole('button', { name: /V/ });
  await page.evaluate(async () => {
    const c = new OffscreenCanvas(40, 30);
    c.getContext('2d')!.fillRect(0, 0, 20, 20);
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': await c.convertToBlob() })]);
  });
  await pasteButton.click();
  await expect(files(page)).toHaveCount(1);
  await expect(files(page).first()).toContainText('pasted-1.png');

  // Nothing usable on the clipboard: says so instead of doing nothing.
  await page.goto('/convert');
  await page.evaluate(() => navigator.clipboard.writeText('just text'));
  await page.locator('.drop').getByRole('button', { name: /V/ }).click();
  await expect(page.getByRole('alert')).toHaveText(ui.pasteFailed);
});

test('tool settings are remembered; a format page still preselects its own target', async ({ page }) => {
  const img = () => makeImage(page, { w: 64, h: 48 });
  await openTool(page, 'compress');
  await upload(page, await img());
  await radio(page, 'AVIF').click();
  await radio(page, ui.bySize).click();
  await page.locator('#ms').fill('150');

  await openTool(page, 'compress');
  await upload(page, await img());
  await expect(radio(page, 'AVIF')).toHaveAttribute('aria-checked', 'true');
  await expect(radio(page, ui.bySize)).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('#ms')).toHaveValue('150');

  await openTool(page, 'convert');
  await upload(page, await img());
  await radio(page, 'WebP').click();
  await openTool(page, 'heic-to-jpg'); // a format page; waits until it is interactive
  await upload(page, await img());
  await expect(radio(page, 'JPG')).toHaveAttribute('aria-checked', 'true');
  await openTool(page, 'convert');
  await upload(page, await img());
  await expect(radio(page, 'WebP')).toHaveAttribute('aria-checked', 'true');
});

test('the options stay in place while an encoder loads', async ({ page, context }) => {
  let release = () => {};
  const held = new Promise<void>((r) => { release = r; });
  await context.route(/avif_enc.*\.wasm/, async (route) => { await held; await route.continue(); });
  await openTool(page, 'compress');
  await upload(page, await makeImage(page, { w: 64, h: 48 }));
  const loading = page.getByText(ui.loadingEncoder);
  await expect(loading).toHaveCount(0); // WebP, the default, is ready
  const top = async () => (await radio(page, ui.bySize).boundingBox())!.y;
  const before = await top();
  await radio(page, 'AVIF').click();
  await expect(loading).toBeVisible();
  expect(await top()).toBe(before);
  release();
  await expect(loading).toHaveCount(0);
  expect(await top()).toBe(before);
});
