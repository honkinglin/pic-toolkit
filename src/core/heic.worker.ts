/// <reference lib="webworker" />
import { fitsCanvas } from './canvas-limit';

// libheif runs here so decoding a 12 MP photo doesn't freeze the page.
type Lib = { HeifDecoder: new () => { decode(b: Uint8Array): HeifImage[] } };
interface HeifImage {
  get_width(): number; get_height(): number;
  display(d: ImageData, cb: (r: ImageData | null) => void): void;
  free?(): void;
}

let lib: Promise<Lib> | undefined;
const load = () => (lib ??= import('libheif-js/libheif-wasm/libheif-bundle.mjs').then((m) => m.default() as Promise<Lib>));

self.onmessage = async (e: MessageEvent<{ id: number; file: Blob; quality: number }>) => {
  const { id, file, quality } = e.data;
  try {
    const { HeifDecoder } = await load();
    const images = new HeifDecoder().decode(new Uint8Array(await file.arrayBuffer()));
    const img = images[0];
    if (!img) throw new Error('No image in HEIC file');
    const w = img.get_width(), h = img.get_height();
    const data = await new Promise<ImageData>((ok, bad) =>
      img.display(new ImageData(w, h), (r) => (r ? ok(r) : bad(new Error('HEIC decode failed')))));
    images.forEach((i) => i.free?.());
    let blob: Blob;
    if (fitsCanvas(w, h)) {
      const c = new OffscreenCanvas(w, h);
      c.getContext('2d')!.putImageData(data, 0, 0);
      blob = await c.convertToBlob({ type: 'image/jpeg', quality });
    } else {
      const { encode } = await import('@jsquash/jpeg');
      blob = new Blob([await encode(data, { quality: Math.round(quality * 100) })], { type: 'image/jpeg' });
    }
    (self as unknown as Worker).postMessage({ id, blob });
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: String((err as Error)?.message ?? err) });
  }
};
