// Filters and color: preview and download match, one look for several photos, formats, settings remembered.
import type { Page } from '@playwright/test';
import { button, download, expect, imageInfo, makeImage, openTool, panelButton, radio, test, ui, upload, zipNames, type FileArg } from './helpers';

/** Four upright stripes of plain color. */
const STRIPES = ['#c81e28', '#808080', '#f0c8aa', '#1e3c8c'];
async function stripes(page: Page, name: string, w = 800): Promise<FileArg> {
  const b64 = await page.evaluate(async ([colors, w]) => {
    const c = new OffscreenCanvas(w, 400), g = c.getContext('2d')!;
    colors.forEach((f, i) => { g.fillStyle = f; g.fillRect((i * w) / 4, 0, w / 4, 400); });
    const u = new Uint8Array(await (await c.convertToBlob()).arrayBuffer());
    return btoa(Array.from(u, (b) => String.fromCharCode(b)).join(''));
  }, [STRIPES, w] as const);
  return { name, mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') };
}
type Px = [number, number, number];
/** The stripes' colors in a file. */
const inFile = (page: Page, file: Buffer, type = 'png') => page.evaluate(async ([b64, type]) => {
  const bm = await createImageBitmap(await (await fetch(`data:image/${type};base64,${b64}`)).blob());
  const g = new OffscreenCanvas(bm.width, bm.height).getContext('2d')!;
  g.drawImage(bm, 0, 0);
  return [1, 3, 5, 7].map((k) => [...g.getImageData(Math.floor((bm.width * k) / 8), bm.height / 2, 1, 1).data].slice(0, 3) as [number, number, number]);
}, [file.toString('base64'), type] as const);
const inPreview = (page: Page) => page.locator('.ft-stage canvas').evaluate((c: HTMLCanvasElement) => {
  const g = c.getContext('2d')!;
  return [1, 3, 5, 7].map((k) => [...g.getImageData(Math.floor((c.width * k) / 8), c.height / 2, 1, 1).data].slice(0, 3) as [number, number, number]);
});
const save = (page: Page) => download(page, () => panelButton(page, ui.download).click());
const off = (a: Px[], b: Px[]) => Math.max(...a.flatMap((p, i) => p.map((v, k) => Math.abs(v - b[i]![k]!))));
const slider = (page: Page, name: string) => page.getByRole('slider', { name });
const original = STRIPES.map((c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) as Px);

test('untouched, a PNG keeps its colors; what the preview shows is what the file holds', async ({ page }) => {
  await openTool(page, 'filters');
  await upload(page, await stripes(page, 'a.png', 2000)); // larger than the preview
  let f = await save(page);
  expect(f.name).toBe('a.edited.png');
  expect(await imageInfo(page, f.buffer)).toEqual({ type: 'png', width: 2000, height: 400 });
  expect(off(await inFile(page, f.buffer), original)).toBe(0);

  await radio(page, ui.ftFilm).click();
  await slider(page, ui.ftStrength).fill('70');
  await slider(page, ui.toWarmth).fill('40');
  await slider(page, ui.toVignette).fill('60');
  await button(page, ui.ftAuto).click();
  await expect.poll(async () => off(await inPreview(page), original)).toBeGreaterThan(20);
  f = await save(page);
  expect(off(await inFile(page, f.buffer), await inPreview(page))).toBeLessThanOrEqual(3);

  await button(page, ui.original).click();
  await expect.poll(async () => off(await inPreview(page), original)).toBe(0);
  await slider(page, ui.toContrast).fill('50'); // a change shows at once, not the original
  await expect(button(page, ui.original)).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(async () => off(await inPreview(page), original)).toBeGreaterThan(20);
  await button(page, ui.reset).click();
  await expect.poll(async () => off(await inPreview(page), original)).toBe(0);
});

test('one look for several photos, each in its own format', async ({ page }) => {
  await openTool(page, 'filters');
  await upload(page, [await stripes(page, 'a.png'), await makeImage(page, { type: 'image/jpeg', name: 'b.jpg' })]);
  await expect(page.getByText(ui.ftAll)).toBeVisible();
  await radio(page, ui.ftMono).click();
  const zip = await download(page, () => panelButton(page, ui.downloadAll).click());
  expect(zip.name).toBe('edited.zip');
  expect(await zipNames(zip.buffer)).toEqual(['a.edited.png', 'b.edited.jpg']);

  await button(page, `${ui.remove}: b.jpg`).click();
  for (const [name, type] of [['JPG', 'jpeg'], ['WebP', 'webp']] as const) {
    await radio(page, name).click();
    const f = await save(page);
    expect(await imageInfo(page, f.buffer)).toEqual({ type, width: 800, height: 400 });
    for (const p of await inFile(page, f.buffer, type)) expect(Math.max(...p) - Math.min(...p)).toBeLessThan(6); // no color left
  }
});

test('the look is remembered; a file that is no picture is named', async ({ page }) => {
  await openTool(page, 'filters');
  await upload(page, await stripes(page, 'a.png'));
  await radio(page, ui.ftSepia).click();
  await slider(page, ui.toFade).fill('25');
  await openTool(page, 'filters');
  await upload(page, [await stripes(page, 'a.png'), { name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('not a picture') }]);
  await expect(page.getByRole('alert')).toContainText('broken.png');
  await expect(radio(page, ui.ftSepia)).toHaveAttribute('aria-checked', 'true');
  await expect(slider(page, ui.toFade)).toHaveValue('25');
});
