import en from '../src/i18n/en.json' with { type: 'json' };
import { clipboard, download, expect, makeImage, openTool, panelButton, test, ui, upload } from './helpers';

const t = en.inapp;

test('a normal browser shows no in-app note', async ({ page }) => {
  await openTool(page, 'compress');
  await expect(page.locator('#inapp')).toBeHidden();
});

test.describe('inside WeChat', () => {
  test.use({
    userAgent: 'Mozilla/5.0 (Linux; Android 14; 23013RK75C; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/116.0.0.0 Mobile Safari/537.36 XWEB/1160117 MicroMessenger/8.0.49.2600(0x28003133) WeChat/arm64 NetType/WIFI Language/zh_CN',
    viewport: { width: 390, height: 844 },
    permissions: async ({ browserName }, use) => { await use(clipboard(browserName)); },
  });

  test('a note explains how to leave, copies the link, and returns when a file is saved', async ({ page, baseURL }) => {
    const bar = page.locator('#inapp');
    await openTool(page, 'compress?from=singlemessage&isappinstalled=0');
    await expect(bar).toContainText(t.wechat);
    await bar.getByRole('button', { name: t.copy }).click();
    await expect(bar.getByRole('button', { name: t.copied })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${new URL(baseURL!).origin}/compress`);

    // Closed, also on the next page…
    await bar.getByRole('button', { name: en.pwa.dismiss }).click();
    await expect(bar).toBeHidden();
    await openTool(page, 'compress');
    await expect(bar).toBeHidden();
    // …until a download, which WeChat may drop silently.
    await upload(page, await makeImage(page, { type: 'image/jpeg' }));
    await panelButton(page, ui.runCompress).click();
    await download(page, () => panelButton(page, ui.download).click());
    await expect(bar).toBeVisible();
  });

  test('a camera that does not start brings the note back', async ({ page }) => {
    await page.addInitScript(() => {
      sessionStorage.setItem('pt:inapp-closed', '1');
      MediaDevices.prototype.getUserMedia = () => Promise.reject(new DOMException('', 'NotAllowedError'));
    });
    await openTool(page, 'id-photo');
    await expect(page.locator('#inapp')).toBeHidden();
    await page.getByRole('button', { name: ui.idTakePhoto }).click();
    await expect(page.getByText(ui.camDenied)).toBeVisible();
    await expect(page.locator('#inapp')).toBeVisible();
  });
});
