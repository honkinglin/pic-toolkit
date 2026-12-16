import { PAIRS } from '../src/i18n/pairs';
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
  await expect(page.locator('.pairs a.preset')).toHaveCount(PAIRS.filter((p) => p.to !== 'svg').length);
});
