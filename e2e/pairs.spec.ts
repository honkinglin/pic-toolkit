import { PAIRS, toolOf } from '../src/i18n/pairs';
import { button, download, expect, fixture, imageInfo, openTool, panelButton, radio, test, ui, upload } from './helpers';

test('every format page serves its own title, canonical URL and valid structured data', async ({ request, baseURL }) => {
  for (const p of PAIRS) for (const prefix of ['', '/zh']) {
    const path = `${prefix}/${p.slug}`;
    const res = await request.get(path);
    expect(res.status(), path).toBe(200);
    const html = await res.text();
    expect(html, path).toContain(`<link rel="canonical" href="`);
    expect(html.match(/rel="canonical" href="([^"]+)"/)![1]!.endsWith(path), path).toBe(true);
    const ld = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]!));
    const faq = ld.flat().find((x) => x['@type'] === 'FAQPage');
    expect(faq?.mainEntity.length, path).toBeGreaterThanOrEqual(2);
  }
  expect(baseURL).toBeTruthy();
});

test('HEIC to JPG: the target is preselected and an iPhone photo converts', async ({ page }) => {
  await openTool(page, 'heic-to-jpg');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('HEIC to JPG');
  await upload(page, fixture('gps.heic', 'image/heic'));
  await expect(radio(page, 'JPG')).toHaveAttribute('aria-checked', 'true');
  await button(page, ui.runConvert).click();
  const f = await download(page, () => panelButton(page, ui.download).click());
  expect(f.name).toBe('gps.jpg');
  expect((await imageInfo(page, f.buffer)).type).toBe('jpeg');
});

test('PNG to SVG uses the vectorizer; home and converter link the format pages', async ({ page }) => {
  await openTool(page, 'png-to-svg');
  await expect(page.locator('input[type=file]')).toBeAttached();
  await page.goto('/');
  await page.locator('a.preset[href="/heic-to-jpg"]').click();
  await expect(page).toHaveURL(/\/heic-to-jpg$/);
  await openTool(page, 'convert');
  await expect(page.locator('.pairs a.preset')).toHaveCount(PAIRS.filter((p) => toolOf(p) === 'convert').length);
});

test('MP4 to GIF runs the video tool; the video tool links its format pages', async ({ page }) => {
  await openTool(page, 'zh/mp4-to-gif');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('MP4 转 GIF');
  await upload(page, fixture('clip.mp4', 'video/mp4'));
  await page.getByRole('button', { name: '生成 GIF' }).click();
  const f = await download(page, () => panelButton(page, '下载 GIF').click());
  expect(f.name).toBe('clip.gif');
  await openTool(page, 'video-to-gif');
  await expect(page.locator('.pairs a.preset')).toHaveCount(3);
  await page.locator('.pairs a.preset[href="/mov-to-gif"]').click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('MOV to GIF');
});
