/** Image ⇄ Base64: data URIs, raw Base64, and the image type from the bytes themselves. */

/** MIME type from the file's first bytes, or null when it is not an image we know. */
export function sniffImageType(b: Uint8Array): string | null {
  const at = (o: number, ...sig: number[]) => sig.every((v, i) => b[o + i] === v);
  const ascii = (o: number, s: string) => [...s].every((c, i) => b[o + i] === c.charCodeAt(0));
  if (at(0, 0x89, 0x50, 0x4e, 0x47)) return 'image/png';
  if (at(0, 0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (ascii(0, 'GIF8')) return 'image/gif';
  if (ascii(0, 'RIFF') && ascii(8, 'WEBP')) return 'image/webp';
  if (ascii(4, 'ftyp')) {
    const brand = String.fromCharCode(...b.slice(8, 12));
    if (/^avi[fs]$/.test(brand)) return 'image/avif';
    if (/^(heic|heix|hevc|mif1|msf1)$/.test(brand)) return 'image/heic';
  }
  if (ascii(0, 'BM')) return 'image/bmp';
  if (at(0, 0x00, 0x00, 0x01, 0x00)) return 'image/x-icon';
  const head = new TextDecoder().decode(b.slice(0, 512)).trimStart().toLowerCase();
  if (head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'))) return 'image/svg+xml';
  return null;
}

export const EXT_OF: Record<string, string> = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/avif': 'avif',
  'image/heic': 'heic', 'image/bmp': 'bmp', 'image/x-icon': 'ico', 'image/svg+xml': 'svg',
};

/** Base64 of bytes (chunked, so big images don't overflow the call stack). */
export function bytesToBase64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

export type Base64Error = 'empty' | 'invalid' | 'not-image';

/**
 * Bytes and type from pasted text: a data URI (`data:image/png;base64,...`), also inside an HTML, CSS or
 * Markdown snippet, or bare Base64, possibly in quotes or `url(...)`, with line breaks, or URL-safe (-_). The type comes from the bytes;
 * a data URI's declared type is only the fallback.
 */
export function parseBase64Image(text: string): { bytes: Uint8Array<ArrayBuffer>; mime: string } | { error: Base64Error } {
  // A data URI anywhere (inside HTML, CSS or Markdown) wins; otherwise strip quotes and url(...) around bare Base64.
  // (Text that starts with a data URI is taken whole, so a line-wrapped one keeps all its lines.)
  const t = text.trim();
  const embedded = /^data:/i.test(t) ? null : /data:[^"')\s]+/i.exec(t);
  let s = embedded ? embedded[0] : t.replace(/^url\(\s*/i, '').replace(/\s*\)\s*;?$/, '').replace(/^["']|["']$/g, '');
  if (!s) return { error: 'empty' };
  let declared: string | null = null;
  const m = /^data:([^;,]*)(?:;[^,]*)?,/i.exec(s);
  if (m) {
    if (!/;base64,/i.test(s.slice(0, m[0].length))) return { error: 'invalid' };
    declared = m[1]?.toLowerCase() || null;
    s = s.slice(m[0].length);
  }
  s = s.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
  if (!s || /[^A-Za-z0-9+/]/.test(s) || s.length % 4 === 1) return { error: 'invalid' };
  let bin: string;
  try { bin = atob(s + '='.repeat((4 - (s.length % 4)) % 4)); } catch { return { error: 'invalid' }; }
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const mime = sniffImageType(bytes) ?? (declared?.startsWith('image/') ? declared : null);
  return mime ? { bytes, mime } : { error: 'not-image' };
}

/** Snippets for embedding a data URI. */
export function base64Snippets(dataUri: string, alt = '') {
  return {
    dataUri,
    base64: dataUri.slice(dataUri.indexOf(',') + 1),
    html: `<img src="${dataUri}" alt="${alt.replace(/"/g, '&quot;')}">`,
    css: `background-image: url("${dataUri}");`,
    markdown: `![${alt.replace(/[[\]]/g, '')}](${dataUri})`,
  };
}
