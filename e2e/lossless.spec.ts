import { readFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { button, download, expect, fixture, linuxWebkit, openTool, panelButton, radio, test, ui, upload } from './helpers';

const W = 256, H = 64;
/** Every alpha from 0 to 255 over changing colors, as exact PNG bytes (a canvas would already alter them). */
function softPng() {
  const raw = Buffer.alloc((W * 4 + 1) * H), px = Buffer.alloc(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) px.set([(x * 3 + y * 5) % 256, (y * 4) % 256, 255 - x, x], (y * W + x) * 4);
  for (let y = 0; y < H; y++) px.copy(raw, y * (W * 4 + 1) + 1, y * W * 4, (y + 1) * W * 4);
  const crcT = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const chunk = (id: string, d: Buffer) => {
    const b = Buffer.concat([Buffer.from(id), d]), out = Buffer.alloc(b.length + 8);
    let c = 0xffffffff; for (const v of b) c = crcT[(c ^ v) & 255]! ^ (c >>> 8);
    out.writeUInt32BE(d.length, 0); b.copy(out, 4); out.writeUInt32BE((c ^ 0xffffffff) >>> 0, b.length + 4);
    return out;
  };
  const head = Buffer.alloc(13); head.writeUInt32BE(W, 0); head.writeUInt32BE(H, 4); head.set([8, 6], 8);
  return { px, file: { name: 'soft.png', mimeType: 'image/png', buffer: Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]) } };
}

/** Pixels as stored in the file. Decoded here with libwebp and a PNG library: browsers round half-transparent colors. */
async function pixels(file: Buffer, type: 'png' | 'webp') {
  (globalThis as any).ImageData ??= class { constructor(public data: Uint8ClampedArray, public width: number, public height: number) {} };
  const dir = `node_modules/@jsquash/${type}`, wasm = readFileSync(type === 'webp' ? `${dir}/codec/dec/webp_dec.wasm` : `${dir}/codec/pkg/squoosh_png_bg.wasm`);
  const { default: decode, init } = await import(`@jsquash/${type}/decode.js`);
  await init(await WebAssembly.compile(wasm));
  const img = await decode(new Uint8Array(file).buffer);
  return Buffer.from(img.data.buffer, img.data.byteOffset, img.data.byteLength);
}

/** Biggest difference in any visible pixel. */
const worst = (a: Buffer, b: Buffer) => { let m = a.length === b.length ? 0 : 999; for (let i = 0; i < a.length; i++) if (a[i | 3]) m = Math.max(m, Math.abs(a[i]! - b[i]!)); return m; };

test('lossless WebP and PNG keep every pixel, half-transparent ones included', async ({ page, browserName }) => {
  test.skip(linuxWebkit(browserName), 'faint colors are lost when reading the picture');
  const { px, file } = softPng();
  await openTool(page, 'png-to-webp');
  expect(worst(px, await pixels(file.buffer, 'png'))).toBe(0); // the reader itself is exact
  await upload(page, file);
  await expect(page.locator('#q')).toBeVisible();
  await page.getByLabel(ui.lossless).check();
  await expect(page.locator('#q')).toBeHidden();
  await button(page, ui.runConvert).click();
  const webp = await download(page, () => panelButton(page, ui.download).click());
  expect(webp.buffer.subarray(0, 60).toString('latin1')).toContain('VP8L');
  expect(worst(px, await pixels(webp.buffer, 'webp'))).toBe(0);
  await radio(page, 'PNG').click();
  await expect(page.getByLabel(ui.lossless)).toBeHidden();
  await button(page, ui.runConvert).click();
  const png = await download(page, () => panelButton(page, ui.download).click());
  expect(worst(px, await pixels(png.buffer, 'png'))).toBe(0);
});

test('lossless WebP is remembered per tool, and off with a size limit', async ({ page }) => {
  await openTool(page, 'compress');
  await upload(page, fixture('gps.png', 'image/png'));
  await radio(page, 'WebP').click();
  await page.getByLabel(ui.lossless).check();
  await radio(page, ui.bySize).click();
  await expect(page.getByLabel(ui.lossless)).toBeHidden();
  await radio(page, ui.byQuality).click();
  await openTool(page, 'compress');
  await upload(page, fixture('gps.png', 'image/png'));
  await expect(page.getByLabel(ui.lossless)).toBeChecked();
});
