/** Main-thread handle for the animation worker: decoding and encoding GIF and WebP happen off the UI thread. */
import { isAnimatedGif, type DecodedGif, type GifFrame } from './gif';
import { isAnimatedWebp } from './webp-anim';

export type AnimationFormat = 'gif' | 'webp';

/** Frames are srcWidth×srcHeight and get scaled to width×height before encoding. */
export interface AnimationJob {
  frames: GifFrame[];
  srcWidth: number;
  srcHeight: number;
  width: number;
  height: number;
  format: AnimationFormat;
  /** GIF: palette size per frame. */
  colors?: number;
  /** WebP: 0–1. */
  quality?: number;
  /** WebP: keep every pixel exactly; ignores `quality`, not with `maxBytes`. */
  lossless?: boolean;
  /** Times played; 0 (default) = forever. */
  plays?: number;
  /** Byte budget: best quality under it, smaller pictures if needed. Ignores `quality`. */
  maxBytes?: number;
}
export interface AnimationResult { bytes: Uint8Array<ArrayBuffer>; width: number; height: number; quality?: number; fits?: boolean }

export type GifIn =
  | { type: 'decode'; id: number; buf: ArrayBuffer }
  | { type: 'encode'; id: number; job: AnimationJob };

export type GifOut =
  | { type: 'decoded'; id: number; animation: DecodedGif }
  | { type: 'progress'; id: number; done: number; total: number }
  | { type: 'encoded'; id: number; result: AnimationResult }
  | { type: 'error'; id: number; message: string };

/** Whether a file is a GIF or WebP with more than one frame. */
export async function isAnimated(file: Blob & { name?: string }): Promise<boolean> {
  const gif = file.type === 'image/gif' || /\.gif$/i.test(file.name ?? ''), webp = file.type === 'image/webp' || /\.webp$/i.test(file.name ?? '');
  if (!gif && !webp) return false;
  const b = new Uint8Array(await (webp ? file.slice(0, 32) : file).arrayBuffer());
  return isAnimatedWebp(b) || isAnimatedGif(b);
}

export class GifWorker {
  private worker = new Worker(new URL('./gif.worker.ts', import.meta.url), { type: 'module' });
  private seq = 0;
  private jobs = new Map<number, { resolve(v: unknown): void; reject(e: Error): void; onProgress?: (done: number, total: number) => void }>();

  constructor() {
    this.worker.onmessage = (e: MessageEvent<GifOut>) => {
      const m = e.data, job = this.jobs.get(m.id);
      if (!job) return;
      if (m.type === 'progress') { job.onProgress?.(m.done, m.total); return; }
      this.jobs.delete(m.id);
      if (m.type === 'error') job.reject(new Error(m.message));
      else if (m.type === 'decoded') job.resolve(m.animation);
      else job.resolve(m.result);
    };
  }

  private run<T>(msg: GifIn, transfer: Transferable[], onProgress?: (done: number, total: number) => void): Promise<T> {
    return new Promise((resolve, reject) => {
      this.jobs.set(msg.id, { resolve: resolve as (v: unknown) => void, reject, onProgress });
      this.worker.postMessage(msg, transfer);
    });
  }

  /** Every frame of a GIF or WebP as a full RGBA image (one for a still picture). The buffer is transferred. */
  decode(buf: ArrayBuffer): Promise<DecodedGif> {
    return this.run({ type: 'decode', id: ++this.seq, buf }, [buf]);
  }

  /**
   * GIF or animated WebP bytes. The frames' pixels are copied, so the caller keeps its frames; with `give`, they are
   * handed over instead (no copy: half the memory for long clips) and unusable afterwards.
   */
  encode(job: AnimationJob, onProgress?: (done: number, total: number) => void, give = false): Promise<AnimationResult> {
    const frames = give ? job.frames : job.frames.map((f) => ({ rgba: f.rgba.slice(), delay: f.delay }));
    return this.run({ type: 'encode', id: ++this.seq, job: { ...job, frames } }, frames.map((f) => f.rgba.buffer), onProgress);
  }

  dispose() { this.worker.terminate(); }
}
