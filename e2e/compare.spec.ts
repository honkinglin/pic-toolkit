import { button, expect, fill, makeImage, openTool, radio, test, ui, upload } from './helpers';

test('compare: drag, keys, zoom and swap', async ({ page }) => {
  await openTool(page, 'compare');
  await upload(page, await makeImage(page, { w: 800, h: 600, name: 'one.png' }));
  await upload(page, await makeImage(page, { w: 400, h: 300, hue: 200, name: 'two.png' }));
  const line = page.getByRole('slider', { name: ui.cmpSlider });
  await expect(line).toHaveAttribute('aria-valuenow', '50');
  await expect(page.locator('.stagebar .dim')).toHaveText('800×600 → 400×300');

  // Dragging anywhere on the picture moves the divider, and both pictures are cut there.
  const box = (await page.locator('.cmp-view').boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.7, box.y + 40);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.25, box.y + 40, { steps: 4 });
  await page.mouse.up();
  await expect(line).toHaveAttribute('aria-valuenow', '25');
  const cut = () => page.locator('.cmp-stage').evaluate((el) => parseFloat(getComputedStyle(el).getPropertyValue('--x')));
  expect(await cut()).toBeCloseTo(box.width * 0.25, 0);
  await line.focus();
  await page.keyboard.press('ArrowRight');
  await expect(line).toHaveAttribute('aria-valuenow', '30');

  // Zoomed in: dragging the picture moves it, the divider stays in view and the cut follows.
  await radio(page, '400%').click();
  const scroll = () => page.locator('.cmp-scroll').evaluate((el) => el.scrollLeft);
  const from = await scroll();
  expect(from).toBeGreaterThan(500); // still looking at the middle
  const v = (await page.locator('.cmp-view').boundingBox())!;
  await page.mouse.move(v.x + v.width * 0.6, v.y + 60);
  await page.mouse.down();
  await page.mouse.move(v.x + v.width * 0.6 - 120, v.y + 60, { steps: 3 });
  await page.mouse.up();
  await expect.poll(scroll).toBeCloseTo(from + 120, -1);
  await expect(line).toHaveAttribute('aria-valuenow', '30');
  await expect.poll(async () => (await cut()) - (await scroll())).toBeCloseTo(v.width * 0.3, -1);
  // The handle still moves the divider.
  const h = (await line.boundingBox())!;
  await page.mouse.move(h.x + h.width / 2, h.y + 80);
  await page.mouse.down();
  await page.mouse.move(v.x + v.width * 0.8, h.y + 80, { steps: 3 });
  await page.mouse.up();
  await expect(line).toHaveAttribute('aria-valuenow', '80');

  await button(page, ui.cmpSwap).click();
  await expect(page.locator('.cmp-a')).toHaveAttribute('alt', `${ui.cmpBefore}: two.png`);

  // A picture of another shape: said so.
  await upload(page, await makeImage(page, { w: 300, h: 300, name: 'square.png' }));
  await expect(page.locator('.cmp .hint')).toContainText(ui.cmpShape);
});

test('compare: a file that is no picture is reported', async ({ page }) => {
  await openTool(page, 'compare');
  await upload(page, [await makeImage(page), { name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('nope') }]);
  await expect(page.getByRole('alert')).toHaveText(ui.cmpBad);
});

test('compressor: the result can be compared with the original', async ({ page }) => {
  await openTool(page, 'compress');
  await upload(page, await makeImage(page, { w: 800, h: 600 }));
  await button(page, ui.runCompress).click();
  const toggle = page.getByRole('button', { name: ui.cmpSlider });
  await toggle.click();
  await expect(page.getByRole('slider', { name: ui.cmpSlider })).toBeVisible();
  await expect(page.locator('.cmp-b')).toHaveAttribute('alt', /photo\.webp$/);
  await toggle.click();
  await expect(page.locator('.cmp')).toHaveCount(0);
});

test('compare: differences are marked and measured', async ({ page }) => {
  await openTool(page, 'compare');
  const one = await makeImage(page, { w: 800, h: 600, name: 'one.png' });
  await upload(page, [one, { ...one, name: 'copy.png' }]);
  await radio(page, ui.cmpDiff).click();
  const status = page.locator('.cmp-diff [role=status]');
  await expect(status).toHaveText(ui.cmpSame);
  await expect(page.getByRole('slider', { name: ui.cmpSlider })).toHaveCount(0);

  // An 80×60 patch, slightly darker: 1% of the picture.
  const b64 = await page.evaluate(async (src) => {
    const im = await createImageBitmap(await (await fetch(`data:image/png;base64,${src}`)).blob());
    const c = document.createElement('canvas'); c.width = 800; c.height = 600;
    const g = c.getContext('2d')!; g.drawImage(im, 0, 0);
    const d = g.getImageData(200, 200, 80, 60); // in the white circle
    for (let i = 0; i < d.data.length; i += 4) d.data[i] = 255 - 20;
    g.putImageData(d, 200, 200);
    return c.toDataURL('image/png').split(',')[1]!;
  }, one.buffer.toString('base64'));
  await upload(page, { name: 'edited.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') });
  await expect(status).toHaveText(fill(ui.cmpShare, { p: 1 }));
  const px = (x: number, y: number) => page.locator('.cmp-stage canvas').evaluate((c, [x, y]) => [...(c as HTMLCanvasElement).getContext('2d')!.getImageData(x!, y!, 1, 1).data], [x, y]);
  const [r, g] = await px(240, 230);
  expect(r! - g!).toBeGreaterThan(80);
  const [r2, g2] = await px(100, 100);
  expect(r2).toBe(g2);
  await page.getByLabel(ui.cmpIgnore).fill('30');
  await expect(status).toHaveText(ui.cmpBelow);
  await radio(page, ui.cmpSlide).click();
  await expect(page.getByRole('slider', { name: ui.cmpSlider })).toBeVisible();
});
