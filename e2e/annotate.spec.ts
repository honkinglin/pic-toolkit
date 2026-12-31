import type { Page } from '@playwright/test';
import { button, clipboard, download, expect, fill, imageInfo, makeImage, openTool, panelButton, radio, test, ui, upload } from './helpers';

/** Points are fractions of the picture. */
async function stage(page: Page) {
  const at = async ([x, y]: [number, number]) => { const b = (await page.locator('.an-stage').boundingBox())!; return [b.x + b.width * x, b.y + b.height * y] as const; };
  return {
    click: async (p: [number, number]) => page.mouse.click(...(await at(p))),
    drag: async (from: [number, number], to: [number, number]) => {
      await page.mouse.move(...(await at(from))); await page.mouse.down();
      await page.mouse.move(...(await at(to)), { steps: 5 }); await page.mouse.up();
    },
  };
}
const mark = (page: Page, i: number, kind: string) => page.getByRole('application', { name: new RegExp(`^${fill(ui.anKeys, { i, kind }).split('.')[0]}`) });
const marks = (page: Page) => page.locator('.an-box');
const boxOf = (page: Page, i: number) => marks(page).nth(i).evaluate((el) => { const s = (el as HTMLElement).style; return [s.left, s.top, s.width, s.height].map(parseFloat) as [number, number, number, number]; });

/** Colors of the saved picture at fractions of its size. */
async function colors(page: Page, buffer: Buffer, pts: [number, number][]) {
  return page.evaluate(async ([b64, pts]) => {
    const bm = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const g = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })!;
    return (pts as [number, number][]).map(([x, y]) => { g.clearRect(0, 0, 1, 1); g.drawImage(bm, Math.floor(x * bm.width), Math.floor(y * bm.height), 1, 1, 0, 0, 1, 1); return [...g.getImageData(0, 0, 1, 1).data.slice(0, 3)]; });
  }, [buffer.toString('base64'), pts] as const);
}
const near = (c: number[], hex: string, off = 12) => [1, 3, 5].every((i, k) => Math.abs(parseInt(hex.slice(i, i + 2), 16) - c[k]!) <= off);

test('annotate: draw every kind of mark and save it', async ({ page }) => {
  await openTool(page, 'annotate');
  await upload(page, await makeImage(page, { scene: 'text', w: 1000, h: 600, text: ' ' }));
  await expect(panelButton(page, ui.download)).toBeDisabled();
  const s = await stage(page);

  await s.drag([0.1, 0.5], [0.3, 0.5]); // the arrow is the first tool
  await radio(page, ui.an_rect).click();
  await s.drag([0.4, 0.1], [0.6, 0.4]);
  await radio(page, ui.an_ellipse).click();
  await s.drag([0.7, 0.1], [0.9, 0.4]);
  await radio(page, ui.an_highlight).click();
  await s.drag([0.1, 0.8], [0.4, 0.805]);
  await radio(page, ui.an_pen).click();
  await s.drag([0.5, 0.6], [0.6, 0.6]);
  await radio(page, ui.an_step).click();
  await s.click([0.7, 0.6]);
  await s.click([0.8, 0.6]);
  await radio(page, ui.an_text).click();
  await page.getByText(ui.anPlate).click();
  await s.click([0.6, 0.75]);
  await page.keyboard.type('Hello');
  await page.keyboard.press('Enter');
  await page.keyboard.type('world');
  await s.click([0.05, 0.05]); // done; doesn't start another text
  await expect(page.locator('.an-text')).toHaveCount(0);
  await expect(marks(page)).toHaveCount(8);
  await expect(mark(page, 7, ui.an_step)).toHaveCount(1);
  await expect(mark(page, 8, `${ui.an_text} “Hello`)).toHaveCount(1);

  const f = await download(page, () => panelButton(page, ui.download).click());
  expect(f.name).toBe('text.annotated.png');
  expect(await imageInfo(page, f.buffer)).toEqual({ type: 'png', width: 1000, height: 600 });
  const b = await boxOf(page, 7);
  const c = await colors(page, f.buffer, [[0.2, 0.5], [0.4, 0.25], [0.5, 0.25], [0.8, 0.1], [0.72, 0.12], [0.25, 0.8], [0.55, 0.6], [0.69, 0.6], [(b[0] + b[2] / 2) / 100, (b[1] + 1) / 100]]);
  const red = '#ef4444', white = '#ffffff';
  // Arrow, box (line and inside), ellipse (line and corner), highlighter (see-through), pen, step, text box.
  [red, red, white, red, white, '#fdeba2', red, red, red].forEach((want, i) => expect(near(c[i]!, want), `${i}: ${c[i]} should be ${want}`).toBe(true));
});

test('annotate: change a mark afterwards, undo and redo', async ({ page }) => {
  await openTool(page, 'annotate');
  await upload(page, await makeImage(page, { w: 1000, h: 600 }));
  const s = await stage(page);
  await radio(page, ui.an_rect).click();
  await s.drag([0.2, 0.2], [0.4, 0.5]);
  const first = await boxOf(page, 0);
  await s.drag([0.4, 0.5], [0.5, 0.7]); // its corner
  let b = await boxOf(page, 0);
  expect(b[0]).toBeCloseTo(first[0], 1);
  expect(b[2] - first[2]).toBeCloseTo(10, 0);
  await s.drag([0.2, 0.4], [0.3, 0.4]); // its side: move
  b = await boxOf(page, 0);
  expect(b[0] - first[0]).toBeCloseTo(10, 0);
  // Inside the box is free for another mark.
  await s.drag([0.4, 0.3], [0.45, 0.45]);
  await expect(marks(page)).toHaveCount(2);

  // A slider makes one undo step, and changes the selected mark only.
  const size = page.getByRole('slider', { name: ui.anSize });
  for (let i = 0; i < 3; i++) await size.press('ArrowRight');
  expect((await boxOf(page, 0))[2]).toBeCloseTo(b[2], 3);
  await button(page, ui.undo).click();
  await button(page, ui.undo).click();
  await expect(marks(page)).toHaveCount(1);
  await button(page, ui.anRedo).click();
  await expect(marks(page)).toHaveCount(2);

  // Pick a mark with "select" and delete it.
  await radio(page, ui.an_select).click();
  await s.click([0.3, 0.4]);
  await expect(marks(page).nth(0)).toHaveClass(/ on/);
  await page.keyboard.press('Delete');
  await expect(marks(page)).toHaveCount(1);
  await button(page, ui.anClear).click();
  await expect(marks(page)).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(marks(page)).toHaveCount(1);
});

test('annotate: edit, empty and cancel a text; text at the edge stays inside', async ({ page }) => {
  await openTool(page, 'annotate');
  await upload(page, await makeImage(page, { w: 1000, h: 600 }));
  const s = await stage(page);
  await radio(page, ui.an_text).click();
  await s.click([0.97, 0.3]);
  await page.keyboard.type('A long line of text');
  await page.keyboard.press('Escape');
  const b = await boxOf(page, 0);
  expect(b[0] + b[2]).toBeLessThanOrEqual(100.1);
  await s.click([0.9, 0.3]);
  await expect(page.locator('.an-text')).toHaveValue('A long line of text');
  await page.keyboard.type('Short');
  await radio(page, ui.an_select).click();
  await expect(mark(page, 1, `${ui.an_text} “Short`)).toHaveCount(1);
  await button(page, ui.undo).click();
  await expect(mark(page, 1, `${ui.an_text} “A long line of text`)).toHaveCount(1);
  // Nothing typed: nothing added, and nothing to undo.
  await button(page, ui.undo).click();
  await radio(page, ui.an_text).click();
  await s.click([0.3, 0.3]);
  await expect(page.locator('.an-text')).toBeFocused();
  await s.click([0.6, 0.6]);
  await expect(page.locator('.an-text')).toHaveCount(0);
  await expect(marks(page)).toHaveCount(0);
  await expect(button(page, ui.undo)).toBeDisabled();
});

test('annotate: copy the result', async ({ page, context, browserName }) => {
  test.skip(browserName === 'webkit', 'reading an image back from the clipboard needs a real paste there');
  await context.grantPermissions(clipboard(browserName));
  await openTool(page, 'annotate');
  await upload(page, await makeImage(page, { w: 600, h: 400 }));
  await button(page, ui.anAdd).click();
  await panelButton(page, ui.btCopy).click();
  await expect(panelButton(page, ui.copied)).toBeVisible();
  expect(await page.evaluate(async () => { const [i] = await navigator.clipboard.read(); const b = await createImageBitmap(await i!.getType('image/png')); return [b.width, b.height]; })).toEqual([600, 400]);
});

test('annotate from the keyboard', async ({ page }) => {
  await openTool(page, 'annotate');
  await upload(page, await makeImage(page, { w: 600, h: 400 }));
  await button(page, ui.anAdd).press('Enter');
  await expect(mark(page, 1, ui.an_arrow)).toBeFocused();
  const a = await boxOf(page, 0);
  await page.keyboard.press('ArrowRight');
  expect((await boxOf(page, 0))[0] - a[0]).toBeCloseTo(1, 1);
  await page.keyboard.press('Shift+ArrowRight');
  expect((await boxOf(page, 0))[2] - a[2]).toBeCloseTo(1, 1);
  await radio(page, ui.an_text).click();
  await button(page, ui.anAdd).press('Enter');
  await page.keyboard.type('Hi');
  await page.keyboard.press('Escape');
  await expect(mark(page, 2, `${ui.an_text} “Hi”`)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('.an-text')).toBeFocused();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Delete');
  await expect(marks(page)).toHaveCount(1);
  await expect(button(page, ui.anAdd)).toBeFocused();
});

test('annotate: the picture stays in place when tools change, and on a phone a long one scrolls with "select"', async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL, viewport: { width: 393, height: 800 }, hasTouch: true });
  await openTool(page, 'annotate');
  await upload(page, await makeImage(page, { w: 400, h: 2400 }));
  const top = async () => (await page.locator('.an-stage').boundingBox())!.y;
  const y = await top();
  const touch = () => page.locator('.an-stage').evaluate((el) => getComputedStyle(el).touchAction);
  for (const k of ['select', 'arrow', 'rect', 'ellipse', 'text', 'step', 'highlight', 'pen'] as const) {
    await radio(page, ui[`an_${k}`]).click();
    expect(await top(), k).toBe(y);
    expect(await touch(), k).toBe(k === 'select' ? 'pan-y' : 'none');
  }
  // A tap places a step.
  await radio(page, ui.an_step).click();
  const b = (await page.locator('.an-stage').boundingBox())!;
  await page.touchscreen.tap(b.x + b.width / 2, b.y + 60);
  await expect(mark(page, 1, ui.an_step)).toHaveCount(1);
  await page.close();
});
