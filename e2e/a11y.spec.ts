import { button, expect, fill, makeImage, openTool, panelButton, radio, test, ui, upload } from './helpers';

// Everything a mouse can do, from the keyboard (painting in the object eraser excepted), and what screen readers hear.

test('landmarks, headings and the skip link', async ({ page, browserName }) => {
  await page.goto('/');
  await expect(page.getByRole('main')).toHaveCount(1);
  await expect(page.locator('#tools').getByRole('heading', { level: 2, name: 'Image Converter' })).toBeVisible();
  await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab'); // Safari's Tab skips links unless set otherwise
  await expect(page.locator('.skip')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('main')).toBeFocused();
});

test('convert from the keyboard: the drop zone opens the file dialog, arrows switch options, progress is announced', async ({ page }) => {
  await openTool(page, 'convert');
  const image = await makeImage(page);
  for (const key of ['Enter', 'Space']) {
    await page.locator('.drop-btn').focus();
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press(key)]);
    if (key === 'Space') await chooser.setFiles(image);
  }
  const checked = page.getByRole('radiogroup').first().locator('[role=radio][aria-checked=true]');
  await checked.focus();
  const before = await checked.textContent();
  await page.keyboard.press('ArrowRight');
  await expect(checked).toBeFocused();
  expect(await checked.textContent()).not.toBe(before);
  await page.keyboard.press('ArrowLeft');
  await expect(checked).toHaveText(before!);
  await button(page, ui.runConvert).press('Enter');
  await expect(page.locator('#live')).toHaveText(ui.srDone);
});

test('crop: arrow keys move the box, Shift resizes it, never past the edges', async ({ page }) => {
  await openTool(page, 'crop');
  await upload(page, await makeImage(page, { w: 600, h: 400 }));
  const [w, h] = [page.locator('.num input').nth(0), page.locator('.num input').nth(1)];
  const box = page.getByRole('application', { name: ui.cropKeys });
  await box.focus();
  for (let i = 0; i < 10; i++) await page.keyboard.press('Shift+ArrowLeft');
  for (let i = 0; i < 5; i++) await page.keyboard.press('Shift+ArrowUp');
  await expect(w).toHaveValue('540');
  await expect(h).toHaveValue('370');
  const left = () => box.evaluate((el) => parseFloat((el as HTMLElement).style.left));
  await page.keyboard.press('ArrowRight');
  expect(await left()).toBeCloseTo(1, 1);
  for (let i = 0; i < 20; i++) await page.keyboard.press('ArrowRight');
  expect(await left()).toBeCloseTo(10, 1); // 60 of 600 px: against the right edge
  await expect(w).toHaveValue('540');
  // A fixed ratio stays fixed.
  await radio(page, '1:1').click();
  await box.focus();
  await page.keyboard.press('Shift+ArrowUp');
  expect(await w.inputValue()).toBe(await h.inputValue());
});

test('redact: add, move, size, undo and delete a box from the keyboard', async ({ page }) => {
  await openTool(page, 'redact');
  await upload(page, await makeImage(page, { w: 600, h: 400 }));
  await button(page, ui.rdAdd).press('Enter');
  const box = page.getByRole('application', { name: fill(ui.rdBoxKeys, { i: 1 }) });
  await expect(box).toBeFocused();
  const style = () => box.evaluate((el) => { const s = (el as HTMLElement).style; return [s.left, s.top, s.width, s.height].map((v) => Math.round(parseFloat(v))); });
  expect(await style()).toEqual([38, 38, 25, 25]);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+ArrowRight');
  expect(await style()).toEqual([39, 38, 26, 25]);
  await page.keyboard.press('ControlOrMeta+z');
  expect(await style()).toEqual([39, 38, 25, 25]);
  await expect(panelButton(page, ui.download)).toBeEnabled();
  await box.focus();
  await page.keyboard.press('Delete');
  await expect(box).toHaveCount(0);
  await expect(button(page, ui.rdAdd)).toBeFocused();
});

test('color picker: arrows move the magnifier and read the color out, Enter keeps it', async ({ page }) => {
  await openTool(page, 'color');
  await upload(page, await makeImage(page));
  await page.locator('.cl-canvas').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.cl-loupe')).toBeVisible();
  await expect(page.locator('#live')).toHaveText(/^#[0-9A-F]{6}$/i);
  const hex = (await page.locator('#live').textContent())!;
  await page.keyboard.press('Enter');
  await expect(page.locator('.cl-chip', { hasText: hex }).first()).toBeVisible();
});
