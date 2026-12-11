import { convertFile } from '@pic-toolkit/core';
import type { ConvertReply, Msg } from './shared';

const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml', bmp: 'image/bmp', ico: 'image/x-icon' };

chrome.runtime.onMessage.addListener((msg: Msg, _sender, reply: (r: ConvertReply) => void) => {
  if (msg.target !== 'offscreen' || msg.type !== 'convert') return;
  run(msg.src, msg.format).then(reply);
  return true;
});

async function run(src: string, format: 'png' | 'jpeg' | 'webp'): Promise<ConvertReply> {
  let blob: Blob;
  try {
    const res = await fetch(src);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    blob = await res.blob();
  } catch (e) {
    return { ok: false, reason: 'fetch', message: String(e) };
  }
  try {
    // Servers often send a wrong or missing type: fall back to the URL's extension (matters for SVG).
    const ext = src.startsWith('data:') ? '' : (new URL(src).pathname.match(/\.([a-z0-9]+)$/i)?.[1] ?? '').toLowerCase();
    const type = blob.type && blob.type !== 'application/octet-stream' ? blob.type : MIME[ext] ?? '';
    const file = new File([blob], ext ? `image.${ext}` : 'image', { type });
    const out = await convertFile(file, { format, quality: 0.9 });
    const url = URL.createObjectURL(out.blob);
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return { ok: true, url, ext: out.extension };
  } catch (e) {
    return { ok: false, reason: 'decode', message: String(e) };
  }
}
