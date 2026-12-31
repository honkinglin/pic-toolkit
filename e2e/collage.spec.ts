// Photo collage: templates, lines and photos moved by mouse, finger and keyboard, and the downloaded picture.
import { devices, type Page } from '@playwright/test';
import { button, download, expect, fill, imageInfo, openTool, panelButton, radio, test, ui, upload, type FileArg } from './helpers';

const COLORS = ['#ff0000', '#00ff00', '#0000ff', '#ffff00', '#ff00ff', '#00ffff', '#800000', '#008000', '#000080', '#808080'];
/** Plain photos, one color each; `halves`: left half in the color, right half black. */
async function photos(page: Page, n: number, halves = false): Promise<FileArg[]> {
  const b64 = await page.evaluate(async ([colors, n, halves]) => Promise.all(Array.from({ length: n }, async (_, i) => {
    const c = new OffscreenCanvas(600, 400), g = c.getContext('2d')!;
    g.fillStyle = colors[i % colors.length]!; g.fillRect(0, 0, 600, 400);
    if (halves) { g.fillStyle = '#000'; g.fillRect(300, 0, 300, 400); }
    const u = new Uint8Array(await (await c.convertToBlob()).arrayBuffer());
    return btoa(Array.from(u, (b) => String.fromCharCode(b)).join(''));
  })), [COLORS, n, halves] as const);
  return b64.map((b, i) => ({ name: `p${i + 1}.png`, mimeType: 'image/png', buffer: Buffer.from(b, 'base64') }));
}
/** Colors of the downloaded picture at places given as shares of its size; '' = transparent. */
const at = (page: Page, png: Buffer, places: [number, number][]) => page.evaluate(async ([b64, places]) => {
  const bm = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
  const g = new OffscreenCanvas(bm.width, bm.height).getContext('2d')!;
  g.drawImage(bm, 0, 0);
  return places.map(([x, y]) => { const d = g.getImageData(Math.floor(x * (bm.width - 1)), Math.floor(y * (bm.height - 1)), 1, 1).data; return d[3] ? `#${[d[0]!, d[1]!, d[2]!].map((v) => v.toString(16).padStart(2, '0')).join('')}` : ''; });
}, [png.toString('base64'), places] as const);
const save = async (page: Page) => (await download(page, () => panelButton(page, ui.download).click())).buffer;
const cell = (page: Page, n: number) => page.getByRole('button', { name: `${fill(ui.cgPhoto, { n })}:` });
const slider = (page: Page, name: string) => page.getByRole('slider', { name });
const flat = async (page: Page) => { for (const s of [ui.gap, ui.margin]) await slider(page, s).fill('0'); };

test('nine photos become a grid; ratio, size, gap, corners and background apply', async ({ page }) => {
  await openTool(page, 'collage');
  await upload(page, await photos(page, 9));
  await expect(page.locator('.cg-cell')).toHaveCount(9);
  await radio(page, 'PNG').click();
  await radio(page, '1080').click();
  await flat(page);
  const thirds = [1 / 6, 1 / 2, 5 / 6], middles = thirds.flatMap((y) => thirds.map((x): [number, number] => [x, y]));
  let png = await save(page);
  expect(await imageInfo(page, png)).toEqual({ type: 'png', width: 1080, height: 1080 });
  expect(await at(page, png, middles)).toEqual(COLORS.slice(0, 9));
  // Without a gap the photos touch: no background between them.
  expect(await at(page, png, [[0.332, 0.1], [0.3345, 0.1]])).toEqual(COLORS.slice(0, 2));

  await radio(page, '4:5').click();
  await slider(page, ui.gap).fill('40');
  await slider(page, ui.cgCorners).fill('100');
  await radio(page, ui.transparent).click();
  png = await save(page);
  expect(await imageInfo(page, png)).toEqual({ type: 'png', width: 1080, height: 1350 });
  expect(await at(page, png, [[0, 0], [1 / 3, 0.15], ...middles])).toEqual(['', '', ...COLORS.slice(0, 9)]);

  // JPG can't be transparent: white, and it says so.
  await radio(page, 'JPG').click();
  await expect(page.getByText(ui.cgJpgWhite)).toBeVisible();
  const f = await download(page, () => panelButton(page, ui.download).click());
  expect(f.name).toBe('collage.jpg');
  const [corner] = await at(page, f.buffer, [[0, 0]]);
  expect(parseInt(corner!.slice(1, 3), 16)).toBeGreaterThan(245);
});

test('templates, order and dividing lines change the picture', async ({ page }) => {
  await openTool(page, 'collage');
  await upload(page, await photos(page, 2));
  await radio(page, 'PNG').click();
  await flat(page);
  expect(await at(page, await save(page), [[0.25, 0.5], [0.75, 0.5]])).toEqual([COLORS[0], COLORS[1]]);
  await radio(page, fill(ui.cgTemplateN, { n: 2 })).click(); // one above the other
  expect(await at(page, await save(page), [[0.5, 0.25], [0.5, 0.75]])).toEqual([COLORS[0], COLORS[1]]);

  // The line between them, by mouse and by key.
  const line = page.getByRole('separator', { name: fill(ui.cgLine, { n: 1 }) });
  await line.hover(); // scrolls it into view
  const box = (await page.locator('.cg-box').boundingBox())!;
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.7, { steps: 5 });
  await page.mouse.up();
  await expect(line).toHaveAttribute('aria-valuenow', '70');
  await line.press('ArrowDown');
  await expect(line).toHaveAttribute('aria-valuenow', '72');
  expect(await at(page, await save(page), [[0.5, 0.71], [0.5, 0.73]])).toEqual([COLORS[0], COLORS[1]]);
  await button(page, ui.cgReset).click();
  await expect(line).toHaveAttribute('aria-valuenow', '50');

  await button(page, `${ui.moveLater}: p1.png`).click();
  expect(await at(page, await save(page), [[0.5, 0.25], [0.5, 0.75]])).toEqual([COLORS[1], COLORS[0]]);

  // One more photo: a layout for three.
  await upload(page, (await photos(page, 3)).slice(2));
  await expect(page.locator('.cg-cell')).toHaveCount(3);
  await button(page, `${ui.remove}: p1.png`).click();
  await expect(page.locator('.cg-cell')).toHaveCount(2);
});

test('a photo is moved and enlarged inside its cell', async ({ page }) => {
  await openTool(page, 'collage');
  await upload(page, await photos(page, 1, true));
  await radio(page, 'PNG').click();
  await slider(page, ui.margin).fill('0');
  // 600×400 in a square: the middle two thirds show, half red and half black.
  expect(await at(page, await save(page), [[0.4, 0.5], [0.6, 0.5]])).toEqual(['#ff0000', '#000000']);
  await cell(page, 1).scrollIntoViewIfNeeded();
  const box = (await page.locator('.cg-box').boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.9, box.y + box.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect(cell(page, 1)).toHaveAttribute('aria-pressed', 'true'); // dragging chose it and didn't undo that
  expect(await at(page, await save(page), [[0.7, 0.5], [0.8, 0.5]])).toEqual(['#ff0000', '#000000']); // as far as it goes

  await slider(page, `${fill(ui.cgPhoto, { n: 1 })} · ${ui.cgZoom}`).fill('4');
  expect(await at(page, await save(page), [[0.05, 0.5], [0.95, 0.5]])).toEqual(['#ff0000', '#ff0000']);
  await button(page, ui.cgCenter).click();
  expect(await at(page, await save(page), [[0.45, 0.5], [0.55, 0.5]])).toEqual(['#ff0000', '#000000']);
  await cell(page, 1).press('ArrowLeft');
  expect(await at(page, await save(page), [[0.51, 0.5], [0.53, 0.5]])).toEqual(['#ff0000', '#000000']);
});

test('more photos than fit are left out, and it says so', async ({ page }) => {
  await openTool(page, 'collage');
  await upload(page, await photos(page, 22));
  await expect(page.locator('.cg-cell')).toHaveCount(20);
  await expect(page.getByText(fill(ui.cgTooMany, { n: 20 }))).toBeVisible();
});

const { defaultBrowserType: _, ...iphone } = devices['iPhone 15']!;
test.describe('on a phone', () => {
  test.use(iphone);
  test('a tap chooses a photo; only then a finger moves it instead of the page', async ({ page }) => {
    await openTool(page, 'collage');
    await upload(page, await photos(page, 4));
    await expect(cell(page, 2)).toHaveCSS('touch-action', 'auto');
    await cell(page, 2).tap();
    await expect(cell(page, 2)).toHaveAttribute('aria-pressed', 'true');
    await expect(cell(page, 2)).toHaveCSS('touch-action', 'none');
    await cell(page, 2).tap();
    await expect(page.getByText(ui.cgHint)).toBeVisible();
  });
});
