import { readFileSync } from 'node:fs';
import { expect, test as base, type Page } from '@playwright/test';
import en from '../src/i18n/en.json' with { type: 'json' };

/** English UI strings: tests find controls by the text users see. */
export const ui = en.ui;
export const fill = (s: string, vars: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));

export interface FileArg { name: string; mimeType: string; buffer: Buffer }

/**
 * Each test gets a page that may only talk to the site itself: no CDN, no Hugging Face. The AI tools must
 * then load ONNX Runtime and their models from the site's own copies (the fallback used where those hosts
 * are blocked), and the tests need no network. Uncaught page errors fail the test.
 */
export const test = base.extend<{ page: Page }>({
  page: async ({ page, context, baseURL, browserName }, use) => {
    const origin = new URL(baseURL!).origin;
    // On the context, so requests made by the service worker (pwa.spec.ts) are blocked too.
    await context.route('**/*', (route) => (route.request().url().startsWith(origin) || route.request().url().startsWith('data:') || route.request().url().startsWith('blob:') ? route.continue() : route.abort()));
    const errors: string[] = [];
    // Leaving a page while its workers still load is an error in WebKit only.
    const leaving = (m: string) => browserName === 'webkit' && (m === 'Importing a module script is canceled.' || m === '[object ErrorEvent]');
    page.on('pageerror', (e) => { if (!leaving(e.message)) errors.push(e.message); });
    await use(page);
    expect(errors, 'uncaught errors in the page').toEqual([]);
  },
});
export { expect };

/**
 * WebKit on Linux (GitHub) has its own video, clipboard and graphics code, not Safari's. Tests that need those
 * run in WebKit on a Mac only: `test.skip(linuxWebkit(browserName), 'what is missing')`.
 */
export const linuxWebkit = (browserName: string) => browserName === 'webkit' && process.platform === 'linux';

/** Clipboard permissions, by the names each browser knows. */
export const clipboard = (browserName: string) => (browserName === 'chromium' ? ['clipboard-read', 'clipboard-write'] : ['clipboard-read']);

/** Open a tool page and wait until its React island is interactive. */
export async function openTool(page: Page, id: string) {
  await page.goto(`/${id}`);
  await expect(page.locator('astro-island[ssr]')).toHaveCount(0); // hydrated
}

type Scene = 'photo' | 'doc' | 'text' | 'logo';

/**
 * Draw a test image in the page: `photo` (gradient + shapes), `doc` (white page on a dark table),
 * `text` (black words on white, for OCR), `logo` (shape on transparency).
 */
export async function makeImage(page: Page, opts: { scene?: Scene; w?: number; h?: number; type?: string; name?: string; text?: string; hue?: number } = {}): Promise<FileArg> {
  const { scene = 'photo', w = 640, h = 480, type = 'image/png', text = 'Hello PicToolkit 2026', hue = 30 } = opts;
  const b64 = await page.evaluate(async ({ scene, w, h, type, text, hue }) => {
    const c = new OffscreenCanvas(w, h), g = c.getContext('2d')!;
    if (scene === 'photo') {
      const gr = g.createLinearGradient(0, 0, w, h);
      gr.addColorStop(0, `hsl(${hue} 85% 60%)`); gr.addColorStop(1, `hsl(${hue + 180} 70% 35%)`);
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
      g.fillStyle = '#fff'; g.beginPath(); g.arc(w * 0.3, h * 0.4, Math.min(w, h) * 0.18, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#111'; g.fillRect(w * 0.55, h * 0.55, w * 0.3, h * 0.25);
    } else if (scene === 'doc') {
      g.fillStyle = '#3b3b3b'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#fafafa'; g.beginPath(); g.moveTo(w * 0.2, h * 0.12); g.lineTo(w * 0.82, h * 0.1); g.lineTo(w * 0.86, h * 0.9); g.lineTo(w * 0.16, h * 0.88); g.closePath(); g.fill();
      g.fillStyle = '#222'; for (let i = 0; i < 8; i++) g.fillRect(w * 0.27, h * (0.2 + i * 0.08), w * 0.45, h * 0.02);
    } else if (scene === 'text') {
      g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#000'; g.font = `600 ${Math.round(h / 5)}px Arial, Helvetica, sans-serif`; g.textBaseline = 'middle';
      g.fillText(text, w * 0.05, h / 2, w * 0.9);
    } else {
      g.fillStyle = '#2563eb'; g.beginPath(); g.arc(w / 2, h / 2, Math.min(w, h) * 0.4, 0, Math.PI * 2); g.fill();
    }
    const blob = await c.convertToBlob({ type, quality: 0.9 });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let s = ''; for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s);
  }, { scene, w, h, type, text, hue });
  const ext = type.split('/')[1]!.replace('jpeg', 'jpg');
  return { name: opts.name ?? `${scene}.${ext}`, mimeType: type, buffer: Buffer.from(b64, 'base64') };
}

export const fixture = (name: string, mimeType: string): FileArg =>
  ({ name, mimeType, buffer: readFileSync(new URL(`../test/fixtures/${name}`, import.meta.url)) });

/** Give files to the tool's (first) file input. */
export async function upload(page: Page, files: FileArg | FileArg[]) {
  await page.locator('input[type=file]').first().setInputFiles(files);
}

/** Run `action`, wait for the download it starts, and return the file. */
export async function download(page: Page, action: () => Promise<unknown>, timeout = 60_000) {
  const [d] = await Promise.all([page.waitForEvent('download', { timeout }), action()]);
  const path = await d.path();
  return { name: d.suggestedFilename(), buffer: readFileSync(path) };
}

/** Decode an image in the page: its type sniffed from the bytes, and its size. */
export async function imageInfo(page: Page, buffer: Buffer): Promise<{ type: string; width: number; height: number }> {
  const b = buffer;
  const type = b[0] === 0x89 && b[1] === 0x50 ? 'png' : b[0] === 0xff && b[1] === 0xd8 ? 'jpeg' : b.subarray(8, 12).toString() === 'WEBP' ? 'webp'
    : b.subarray(0, 4).toString() === 'GIF8' ? 'gif' : b.subarray(4, 12).toString().startsWith('ftypavi') ? 'avif' : b.subarray(0, 4).toString() === '%PDF' ? 'pdf' : b.subarray(0, 2).toString() === 'PK' ? 'zip' : '?';
  if (!['png', 'jpeg', 'webp', 'gif', 'avif'].includes(type)) return { type, width: 0, height: 0 };
  const size = await page.evaluate(async ([b64, t]) => {
    const bin = atob(b64!); const u = new Uint8Array(bin.length); for (let i = 0; i < u.length; i++) u[i] = bin.charCodeAt(i);
    const bm = await createImageBitmap(new Blob([u], { type: `image/${t}` }));
    return { width: bm.width, height: bm.height };
  }, [buffer.toString('base64'), type] as const);
  return { type, ...size };
}

/** File names inside a ZIP (from its central directory). */
export function zipNames(buf: Buffer): string[] {
  const names: string[] = [];
  for (let i = 0; i + 46 <= buf.length; i++) {
    if (buf.readUInt32LE(i) !== 0x02014b50) continue;
    const n = buf.readUInt16LE(i + 28), extra = buf.readUInt16LE(i + 30), comment = buf.readUInt16LE(i + 32);
    names.push(buf.subarray(i + 46, i + 46 + n).toString());
    i += 45 + n + extra + comment;
  }
  return names;
}

/** Click a button by its visible text (exact). */
export const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
/** A button in the settings panel (rows and stages often have icon buttons with the same label). */
export const panelButton = (page: Page, name: string | RegExp) => page.locator('aside.panel').getByRole('button', { name, exact: typeof name === 'string' });
export const radio = (page: Page, name: string | RegExp) => page.getByRole('radio', { name, exact: typeof name === 'string' });
