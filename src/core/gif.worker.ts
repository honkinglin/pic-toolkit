/// <reference lib="webworker" />
import { decodeGif, encodeGif, type GifFrame } from './gif';
import type { GifIn, GifOut } from './gif-client';

const post = (m: GifOut, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);

/** Scale a frame with the browser's resampler (keeps transparency). */
function scale(f: GifFrame, sw: number, sh: number, w: number, h: number): GifFrame {
  if (sw === w && sh === h) return f;
  const src = new OffscreenCanvas(sw, sh);
  src.getContext('2d')!.putImageData(new ImageData(f.rgba, sw, sh), 0, 0);
  const dst = new OffscreenCanvas(w, h);
  const g = dst.getContext('2d', { willReadFrequently: true })!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, 0, 0, w, h);
  return { rgba: g.getImageData(0, 0, w, h).data, delay: f.delay };
}

self.onmessage = (e: MessageEvent<GifIn>) => {
  const m = e.data;
  try {
    if (m.type === 'decode') {
      const d = decodeGif(m.buf);
      post({ type: 'decoded', id: m.id, width: d.width, height: d.height, frames: d.frames }, d.frames.map((f) => f.rgba.buffer));
    } else {
      const frames = m.frames.map((f) => scale(f, m.srcWidth, m.srcHeight, m.width, m.height));
      const bytes = encodeGif(frames, m.width, m.height, { colors: m.colors, loop: m.loop }, (done) => post({ type: 'progress', id: m.id, done, total: frames.length }));
      post({ type: 'encoded', id: m.id, bytes }, [bytes.buffer]);
    }
  } catch (err) {
    post({ type: 'error', id: m.id, message: String((err as Error)?.message ?? err) });
  }
};
