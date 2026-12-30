import { fitsCanvas } from './canvas-limit';
import { getPool } from './pool';

/**
 * HEIC/HEIF (iPhone photos). Safari decodes them natively; elsewhere libheif (LGPL-3.0, loaded on
 * demand as its own file) runs in a dedicated worker. Inputs are normalised to high-quality JPEG
 * once, at the entry point, so every tool downstream sees an ordinary image.
 */
const HEIC_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs']);
const HEIC_TYPE = /^image\/hei[cf](-sequence)?$/i;

/** Quick check from type/extension only. */
export const looksHeic = (f: Blob & { name?: string }) => HEIC_TYPE.test(f.type) || /\.hei[cf]$/i.test(f.name ?? '');

/** True when the file header says HEIF with an HEVC brand (AVIF shares the container, so check brands). */
export function isHeicHeader(b: Uint8Array): boolean {
  if (b.length < 16 || String.fromCharCode(...b.subarray(4, 8)) !== 'ftyp') return false;
  const size = Math.min(b.length, (b[0]! << 24) | (b[1]! << 16) | (b[2]! << 8) | b[3]!);
  const brands: string[] = [String.fromCharCode(...b.subarray(8, 12))];
  for (let p = 16; p + 4 <= size; p += 4) brands.push(String.fromCharCode(...b.subarray(p, p + 4)));
  if (brands.some((x) => x === 'avif' || x === 'avis')) return false;
  return brands.some((x) => HEIC_BRANDS.has(x)) || ((brands[0] === 'mif1' || brands[0] === 'msf1') && !brands.includes('avif'));
}

export async function isHeic(f: Blob & { name?: string }): Promise<boolean> {
  if (looksHeic(f)) return true;
  if (f.type && f.type !== 'application/octet-stream') return false; // a real image type that isn't HEIC
  return isHeicHeader(new Uint8Array(await f.slice(0, 64).arrayBuffer()));
}

/** Original byte size of files produced by normalizeImageFiles, for honest "before → after" numbers. */
const originalSize = new WeakMap<Blob, number>();
export const sourceSize = (f: Blob) => originalSize.get(f) ?? f.size;

let worker: Worker | undefined;
let seq = 0;
function decodeInWorker(file: Blob, quality: number): Promise<Blob> {
  worker ??= new Worker(new URL('./heic.worker.ts', import.meta.url), { type: 'module' });
  const w = worker;
  const id = ++seq;
  return new Promise((resolve, reject) => {
    const onMsg = (e: MessageEvent<{ id: number; blob?: Blob; error?: string }>) => {
      if (e.data.id !== id) return;
      w.removeEventListener('message', onMsg);
      e.data.blob ? resolve(e.data.blob) : reject(new Error(e.data.error ?? 'HEIC decode failed'));
    };
    w.addEventListener('message', onMsg);
    w.postMessage({ id, file, quality });
  });
}

/** Decode a HEIC file to a JPEG blob (native decoder first, then libheif). */
export async function heicToJpeg(file: Blob, quality = 0.95): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file); // Safari 17+
    if (!fitsCanvas(bmp.width, bmp.height)) { // our own encoder reads it in strips
      const r = await getPool().run({ kind: 'encode', file: bmp, format: 'jpeg', quality });
      return new Blob([r.data], { type: r.mime });
    }
    const c = new OffscreenCanvas(bmp.width, bmp.height);
    c.getContext('2d')!.drawImage(bmp, 0, 0);
    bmp.close();
    return await c.convertToBlob({ type: 'image/jpeg', quality });
  } catch {
    return decodeInWorker(file, quality);
  }
}

/** Replace HEIC files with JPEG files (same name, so outputs are named after the original). */
export async function normalizeImageFiles(files: File[]): Promise<File[]> {
  return Promise.all(files.map(async (f) => {
    if (!(await isHeic(f))) return f;
    const jpeg = await heicToJpeg(f);
    const out = new File([jpeg], f.name, { type: 'image/jpeg', lastModified: f.lastModified });
    originalSize.set(out, f.size);
    return out;
  }));
}
