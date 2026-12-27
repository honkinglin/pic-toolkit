// Responsive images: the files, the code, and that a browser really picks the right file from it.
import { unzipSync } from 'fflate';
import { button, download, expect, fixture, imageInfo, makeImage, openTool, panelButton, test, ui, upload } from './helpers';

test('image pack: files, code, and the browser picks the right size', async ({ page, baseURL }) => {
  await openTool(page, 'image-pack');
  await upload(page, await makeImage(page, { w: 1000, h: 500, type: 'image/jpeg', name: 'My Cat.jpg' }));
  await button(page, ui.rpRun).click();
  await expect(page.getByText(ui.rpNoUpscale.replace('{w}', '1000'))).toBeVisible(); // 1920 wanted
  await page.getByLabel(ui.rpPath).fill('/pics');
  await expect(page.locator('.rp-code pre')).toContainText('/pics/my-cat-480.avif 480w');
  const zip = await download(page, () => panelButton(page, ui.downloadAll).click());
  expect(zip.name).toBe('my-cat-images.zip');
  const files = unzipSync(zip.buffer);
  expect(Object.keys(files).sort()).toEqual([...['avif', 'webp'].flatMap((e) => [480, 960, 1000].map((w) => `my-cat-${w}.${e}`)), 'my-cat-1000.jpg', 'picture.html'].sort());
  for (const [name, data] of Object.entries(files)) {
    const m = /-(\d+)\.(\w+)$/.exec(name);
    if (m) expect(await imageInfo(page, Buffer.from(data)), name).toEqual({ type: m[2]!.replace('jpg', 'jpeg'), width: +m[1]!, height: +m[1]! / 2 });
  }

  // Use the code on a page: narrow window → small AVIF; wide → large; WebP only → WebP.
  const html = new TextDecoder().decode(files['picture.html']);
  await page.context().route('**/pics/*', (r) => { const n = new URL(r.request().url()).pathname.slice(6); return r.fulfill({ body: Buffer.from(files[n]!), contentType: `image/${n.split('.')[1]!.replace('jpg', 'jpeg')}` }); });
  const loaded = async (width: number, code: string) => {
    const p = await page.context().newPage();
    await p.setViewportSize({ width, height: 700 });
    await p.route('**/demo', (r) => r.fulfill({ contentType: 'text/html', body: `<!doctype html><body style="margin:0">${code}` }));
    await p.goto(`${baseURL}/demo`);
    await p.waitForFunction(() => { const i = document.querySelector('img')!; return i.complete && i.naturalWidth > 0; });
    const r = await p.evaluate(() => { const i = document.querySelector('img')!, b = i.getBoundingClientRect(); return [i.currentSrc.split('/').pop(), Math.round(b.width), Math.round(b.height)]; });
    await p.close();
    return r;
  };
  expect(await loaded(400, html)).toEqual(['my-cat-480.avif', 400, 200]);
  expect(await loaded(1400, html)).toEqual(['my-cat-1000.avif', 1000, 500]);
  expect(await loaded(400, html.replace('image/avif', 'image/none'))).toEqual(['my-cat-480.webp', 400, 200]);
});

test('image pack: transparency, same names, HEIC and SVG; new settings drop old results', async ({ page }) => {
  await openTool(page, 'image-pack');
  const logo = await makeImage(page, { scene: 'logo', w: 600, h: 300, name: 'a.png' });
  await upload(page, [logo, { ...logo, name: 'A.png' }, fixture('gps.heic', 'image/heic'),
    { name: 'v.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="40"><path d="M0 0h20v40H0z" fill="#07f"/></svg>') }]);
  await panelButton(page, 'AVIF').click();
  await panelButton(page, 'WebP').click(); // the last one stays on
  await expect(panelButton(page, 'WebP')).toHaveAttribute('aria-pressed', 'true');
  for (const w of ['960', '1920']) await panelButton(page, w).click();
  await button(page, ui.rpRun).click();
  const zip = await download(page, () => panelButton(page, ui.downloadAll).click());
  const files = unzipSync(zip.buffer), names = Object.keys(files);
  expect(names).toEqual(expect.arrayContaining(['a-480.webp', 'a-480.png', 'a-2-480.webp', 'a-2-480.png', 'v-480.webp']));
  expect(names.filter((n) => /^gps-\d+\.(webp|jpg)$/.test(n))).toHaveLength(2);
  expect(names).toHaveLength(9);
  expect(await imageInfo(page, Buffer.from(files['v-480.webp']!))).toEqual({ type: 'webp', width: 480, height: 960 });
  await panelButton(page, '640').click();
  await expect(page.locator('.rp-code')).toHaveCount(0);
  await expect(button(page, ui.rpRun)).toBeVisible();
});
