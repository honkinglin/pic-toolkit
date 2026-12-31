// Long screenshots: overlaps found and removed, order sorted out, joints set by hand, film subtitles.
import type { Page } from '@playwright/test';
import { button, download, expect, fill, imageInfo, openTool, panelButton, radio, test, ui, upload, type FileArg } from './helpers';

const W = 390, H = 700, HEAD = 60, FOOT = 50;
/**
 * Phone screenshots of one chat, scrolled to each of `at`: a title bar (with a clock that moves on), a tab
 * bar, and a color tick at the left edge every 100 px of the chat, to check the result by.
 */
async function shots(page: Page, at: number[], seed = 1): Promise<FileArg[]> {
  const files = await page.evaluate(async ({ at, seed, W, H, HEAD, FOOT }) => {
    const out: string[] = [];
    for (const [n, y0] of at.entries()) {
      const c = new OffscreenCanvas(W, H), g = c.getContext('2d')!;
      let r = seed;
      const rnd = () => (r = (r * 1664525 + 1013904223) % 4294967296) / 4294967296;
      g.fillStyle = '#ededed'; g.fillRect(0, 0, W, H);
      g.font = '15px Arial, sans-serif'; g.textBaseline = 'top';
      for (let y = 20, i = 0; y < 4000; i++) {
        const mine = rnd() < 0.5, lines = 1 + Math.floor(rnd() * 3), w = 120 + rnd() * 130, h = 16 + lines * 20, Y = y - y0 + HEAD;
        const words = Array.from({ length: lines }, () => Array.from({ length: 2 + Math.floor(rnd() * 3) }, () => Math.floor(rnd() * 1e6).toString(36)).join(' '));
        if (Y > -100 && Y < H) {
          g.fillStyle = mine ? '#95ec69' : '#fff'; g.fillRect(mine ? W - 60 - w : 60, Y, w, h);
          g.fillStyle = '#111'; words.forEach((t, k) => g.fillText(t, (mine ? W - 60 - w : 60) + 10, Y + 10 + k * 20, w - 20));
          g.fillStyle = `hsl(${(i * 67) % 360} 60% 55%)`; g.fillRect(mine ? W - 48 : 14, Y, 34, 34);
        }
        y += h + 14 + Math.floor(rnd() * 10);
      }
      for (let k = 0; k < 40; k++) { g.fillStyle = `rgb(${k * 6},0,${255 - k * 6})`; g.fillRect(0, k * 100 - y0 + HEAD, 10, 100); }
      g.fillStyle = '#f7f7f7'; g.fillRect(0, 0, W, HEAD); g.fillRect(0, H - FOOT, W, FOOT);
      g.fillStyle = '#111'; g.fillText(`9:4${n}`, 24, 8); g.fillText('Weekend trip (5)', 130, 34);
      for (let k = 0; k < 4; k++) g.fillRect(40 + k * 95, H - 36, 24, 20);
      const u = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
      let s = ''; for (const b of u) s += String.fromCharCode(b);
      out.push(btoa(s));
    }
    return out;
  }, { at, seed, W, H, HEAD, FOOT });
  return files.map((b, i) => ({ name: `shot-${i + 1}.png`, mimeType: 'image/png', buffer: Buffer.from(b, 'base64') }));
}

/** The tick colors down the left edge as [number of the 100 px block, rows], top to bottom. */
const ticks = (page: Page, png: Buffer) => page.evaluate(async (b64) => {
  const bm = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
  const g = new OffscreenCanvas(1, bm.height).getContext('2d')!;
  g.drawImage(bm, -4, 0);
  const d = g.getImageData(0, 0, 1, bm.height).data, out: [number, number][] = [];
  for (let y = 0; y < bm.height; y++) {
    const k = d[y * 4 + 1] === 0 && d[y * 4]! + d[y * 4 + 2]! === 255 ? d[y * 4]! / 6 : -1;
    if (out.at(-1)?.[0] === k) out.at(-1)![1]++; else out.push([k, 1]);
  }
  return out;
}, png.toString('base64'));
const save = (page: Page) => download(page, () => panelButton(page, ui.download).click());
const joints = (page: Page) => page.locator('.ls-joints > li > button');

/** The chat from its start down to `end`, once, with one title bar and one tab bar. */
async function expectWhole(page: Page, png: Buffer, end: number) {
  expect(await imageInfo(page, png)).toMatchObject({ width: W, height: HEAD + end + FOOT });
  const want: [number, number][] = [[-1, HEAD]];
  for (let k = 0; k * 100 < end; k++) want.push([k, Math.min(100, end - k * 100)]);
  expect(await ticks(page, png)).toEqual([...want, [-1, FOOT]]);
}
const SEEN = H - HEAD - FOOT;

test('scrolled screenshots become one: every row once, in order, one title bar and one tab bar', async ({ page }) => {
  await openTool(page, 'long-screenshot');
  await upload(page, await shots(page, [0, 400, 730, 1200]));
  await expect(joints(page)).toHaveText([/removed/, /removed/, /removed/]);
  await expect(page.getByText(ui.lsSorted)).toBeHidden();
  const f = await save(page);
  expect(f.name).toBe('long-screenshot.png');
  await expectWhole(page, f.buffer, 1200 + SEEN);

  // JPG and WebP of the same size.
  for (const [name, type] of [['JPG', 'jpeg'], ['WebP', 'webp']] as const) {
    await radio(page, name).click();
    expect(await imageInfo(page, (await save(page)).buffer)).toEqual({ type, width: W, height: 1200 + H });
  }
});

test('mixed-up screenshots are put in order; a move by hand stays', async ({ page }) => {
  await openTool(page, 'long-screenshot');
  await upload(page, await shots(page, [800, 0, 1150, 420]));
  await expect(page.getByText(ui.lsSorted)).toBeVisible();
  await expect(joints(page)).toHaveText([/removed/, /removed/, /removed/]);
  await expect(page.locator('.thumbtile img')).toHaveCount(4);
  expect(await page.locator('.thumbtile .tt-img img').evaluateAll((l) => l.map((i) => (i as HTMLImageElement).alt))).toEqual(['shot-2.png', 'shot-4.png', 'shot-1.png', 'shot-3.png']);
  await expectWhole(page, (await save(page)).buffer, 1150 + SEEN);

  await button(page, `${ui.moveEarlier}: shot-3.png`).click();
  await expect(page.getByText(ui.lsSorted)).toBeHidden();
  await expect(page.getByText(ui.lsNoneHint)).toBeVisible();
  expect(await page.locator('.thumbtile .tt-img img').evaluateAll((l) => l.map((i) => (i as HTMLImageElement).alt))).toEqual(['shot-2.png', 'shot-4.png', 'shot-3.png', 'shot-1.png']);
});

test('no overlap: says so, joins them with the bars once, and the joint can be set by hand', async ({ page }) => {
  await openTool(page, 'long-screenshot');
  await upload(page, [(await shots(page, [0]))[0]!, { ...(await shots(page, [2000], 77))[0]!, name: 'other.png' }]);
  await expect(joints(page)).toHaveText([new RegExp(ui.lsNone)]);
  await expect(page.getByText(ui.lsNoneHint)).toBeVisible();

  // Chosen in the preview, set in the panel.
  await button(page, fill(ui.lsSeam, { a: 1, b: 2 })).click();
  const slider = (name: string) => page.getByRole('slider', { name });
  const lower = fill(ui.lsLower, { n: 2 });
  await slider(fill(ui.lsUpper, { n: 1 })).fill('500');
  await slider(lower).fill('99');
  await button(page, fill(ui.lsMorePx, { label: lower })).click();
  await expect(page.getByText(ui.lsNoneHint)).toBeHidden();
  await expect(joints(page)).toContainText(ui.lsManual);
  expect(await imageInfo(page, (await save(page)).buffer)).toMatchObject({ width: W, height: 500 + H - 100 });
  await button(page, ui.lsAuto).click();
  await expect(joints(page)).toContainText(ui.lsNone);
});

test('film subtitles: the first still whole, then only the strips', async ({ page }) => {
  await openTool(page, 'long-screenshot');
  await upload(page, await shots(page, [0, 900, 1800]));
  await radio(page, ui.lsSubtitle).click();
  await page.getByLabel(ui.lsStrip).fill('20');
  await page.getByLabel(ui.lsBelow).fill('10');
  await expect(joints(page)).toHaveCount(0);
  expect(await imageInfo(page, (await save(page)).buffer)).toMatchObject({ width: W, height: H * 0.9 + 2 * H * 0.2 });
});
