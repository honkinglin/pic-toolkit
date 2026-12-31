// SVG: the optimizer (svgtidy in a worker) and SVG input in the converter at a chosen size.
import { button, download, expect, imageInfo, openTool, panelButton, radio, test, ui, upload, type FileArg } from './helpers';

const svg = (name: string, body: string): FileArg => ({ name, mimeType: 'image/svg+xml', buffer: Buffer.from(body) });
const EDITOR = svg('logo.svg', `<?xml version="1.0" encoding="UTF-8"?>
<!-- Generator: Some Editor 1.0 -->
<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="120" height="60" viewBox="0 0 120 60" id="svg1" inkscape:version="1.3">
  <metadata id="meta"><title>logo</title></metadata>
  <g id="layer1" inkscape:label="Layer 1">
    <rect id="box" x="10.000001" y="10.123456" width="40.000002" height="40.000001" style="fill:#3b5bff;stroke:none"/>
    <circle id="dot" cx="85.111111" cy="30.222222" r="20.333333" fill="#ff8800"/>
  </g>
</svg>`);
const ICON = svg('icon.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24"><circle cx="12" cy="12" r="10" fill="#0a0"/></svg>');

test('SVG optimizer: smaller file, same drawing, options apply, pasted code and invalid files', async ({ page }) => {
  await openTool(page, 'svg-optimizer');
  await upload(page, EDITOR);
  await expect(page.locator('aside.panel [role=status]')).toContainText('smaller');
  let f = await download(page, () => panelButton(page, ui.download).click());
  let out = f.buffer.toString();
  expect(f.name).toBe('logo.svg');
  expect(out.length).toBeLessThan(EDITOR.buffer.length / 2);
  expect(out).not.toMatch(/inkscape|metadata|<!--/);
  expect(out).toMatch(/viewBox="0 0 120 60"/);
  // Both previews render (the optimized one is a real picture of the same size).
  const sizes = await page.locator('.sv-compare img').evaluateAll((imgs) => imgs.map((i) => [(i as HTMLImageElement).naturalWidth, (i as HTMLImageElement).naturalHeight]));
  expect(sizes).toEqual([[120, 60], [120, 60]]);

  await page.getByLabel(ui.svResponsive).check();
  // Right after the change: the button waits for the new result instead of saving the old one.
  f = await download(page, () => panelButton(page, ui.download).click());
  expect(f.buffer.toString()).not.toMatch(/ width="120"/);

  // Pasted markup, then a broken file: two files now → ZIP; the broken one is marked.
  await page.getByLabel(ui.svPasteCode).fill(ICON.buffer.toString());
  await button(page, ui.svAddCode).click();
  await upload(page, svg('broken.svg', '<svg xmlns="http://www.w3.org/2000/svg"><g></svg'));
  await expect(page.getByText(ui.svInvalid)).toBeVisible();
  f = await download(page, () => panelButton(page, ui.downloadAll).click());
  expect(f.name).toBe('svg-optimized.zip');
});

test('SVG to PNG at a chosen size, and resizing an SVG draws it at the target size', async ({ page }) => {
  await openTool(page, 'svg-to-png');
  await upload(page, ICON);
  await radio(page, '2048').click();
  await button(page, ui.runConvert).click();
  let f = await download(page, () => panelButton(page, ui.download).click());
  let info = await imageInfo(page, f.buffer);
  expect([info.type, info.width, info.height]).toEqual(['png', 2048, 2048]);

  await openTool(page, 'resize');
  await upload(page, ICON);
  await page.getByPlaceholder(ui.keep).first().fill('1500');
  await button(page, ui.runResize).click();
  f = await download(page, () => panelButton(page, ui.download).click());
  info = await imageInfo(page, f.buffer);
  expect([info.width, info.height]).toEqual([1500, 1500]);
  // Drawn at 1500, not drawn at 1024 and scaled up: it matches the SVG drawn directly at 1500.
  const off = await page.evaluate(async ({ png, svgText }) => {
    const bytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const out = await createImageBitmap(new Blob([bytes(png)]));
    const img = new Image();
    img.src = URL.createObjectURL(new Blob([svgText], { type: 'image/svg+xml' }));
    await img.decode();
    const draw = (src: CanvasImageSource) => {
      const c = new OffscreenCanvas(1500, 1500), g = c.getContext('2d')!;
      g.drawImage(src, 0, 0, 1500, 1500);
      return g.getImageData(0, 0, 1500, 1500).data;
    };
    const a = draw(out), r = draw(img);
    let n = 0;
    for (let i = 3; i < a.length; i += 4) if (Math.abs(a[i]! - r[i]!) > 40) n++;
    return n;
  }, { png: f.buffer.toString('base64'), svgText: ICON.buffer.toString() });
  expect(off).toBeLessThan(20);
});
