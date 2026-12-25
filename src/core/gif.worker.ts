/// <reference lib="webworker" />
import { encode as encodeWebp } from '@jsquash/webp';
import { decodeGif, displayDelay, encodeGif, GIF_MAX_PIXELS, type DecodedGif, type GifFrame } from './gif';
import type { AnimationJob, GifIn, GifOut } from './gif-client';
import { fitToSize } from './target';
import { encodeAnimatedWebp, frameFile, isAnimatedWebp, parseAnimatedWebp, type StillEncoder } from './webp-anim';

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

/** Every frame of an animated WebP as a full picture; the browser decodes each frame's image. */
async function decodeWebp(b: Uint8Array): Promise<DecodedGif> {
  const a = parseAnimatedWebp(b), { width, height } = a;
  if (width * height * a.frames.length > GIF_MAX_PIXELS) throw new Error('Animation too large');
  const g = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!;
  const frames: GifFrame[] = [];
  for (const f of a.frames) {
    const bmp = await createImageBitmap(new Blob([frameFile(f)], { type: 'image/webp' }));
    if (!f.blend) g.clearRect(f.x, f.y, f.width, f.height);
    g.drawImage(bmp, f.x, f.y);
    bmp.close();
    frames.push({ rgba: g.getImageData(0, 0, width, height).data, delay: displayDelay(f.delay) });
    if (f.clear) g.clearRect(f.x, f.y, f.width, f.height);
  }
  return { width, height, frames, plays: a.plays };
}

/** A still picture as an animation of one frame. */
async function decodeStill(buf: ArrayBuffer): Promise<DecodedGif> {
  const bmp = await createImageBitmap(new Blob([buf]));
  const { width, height } = bmp, g = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!;
  g.drawImage(bmp, 0, 0);
  bmp.close();
  return { width, height, frames: [{ rgba: g.getImageData(0, 0, width, height).data, delay: 100 }], plays: 0 };
}

const still: StillEncoder = (img, { quality, lossless }) => encodeWebp(img as ImageData, { quality, lossless: lossless ? 1 : 0 });

async function encode(m: AnimationJob, onFrame: (done: number, total: number) => void) {
  const total = m.frames.length;
  const at = async (quality: number, k: number) => {
    const w = Math.max(1, Math.round(m.width * k)), h = Math.max(1, Math.round(m.height * k));
    const frames = m.frames.map((f) => scale(f, m.srcWidth, m.srcHeight, w, h));
    return m.format === 'gif'
      ? encodeGif(frames, w, h, { colors: m.colors, plays: m.plays }, (n) => onFrame(n, total))
      : encodeAnimatedWebp(frames, w, h, { quality, lossless: m.lossless && !m.maxBytes, plays: m.plays }, still, (n) => onFrame(n, total));
  };
  if (!m.maxBytes) return { bytes: await at(m.quality ?? 0.8, 1), width: m.width, height: m.height };
  const r = await fitToSize(at, m.maxBytes, { lossy: m.format === 'webp' });
  return { bytes: r.data, width: Math.max(1, Math.round(m.width * r.scale)), height: Math.max(1, Math.round(m.height * r.scale)), quality: r.quality / 100, fits: r.fits };
}

self.onmessage = async (e: MessageEvent<GifIn>) => {
  const m = e.data;
  try {
    if (m.type === 'decode') {
      const b = new Uint8Array(m.buf);
      const d = b[0] === 71 && b[1] === 73 && b[2] === 70 ? decodeGif(m.buf) : isAnimatedWebp(b) ? await decodeWebp(b) : await decodeStill(m.buf);
      post({ type: 'decoded', id: m.id, animation: d }, d.frames.map((f) => f.rgba.buffer));
    } else {
      const result = await encode(m.job, (done, total) => post({ type: 'progress', id: m.id, done, total }));
      post({ type: 'encoded', id: m.id, result }, [result.bytes.buffer]);
    }
  } catch (err) {
    post({ type: 'error', id: m.id, message: String((err as Error)?.message ?? err) });
  }
};
