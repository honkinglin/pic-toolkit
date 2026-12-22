/** Main-thread handle for the GIF worker: decoding and encoding happen off the UI thread. */
import type { DecodedGif, GifFrame } from './gif';

export type GifIn =
  | { type: 'decode'; id: number; buf: ArrayBuffer }
  /** Frames are srcWidth×srcHeight and get scaled to width×height before encoding. */
  | { type: 'encode'; id: number; frames: GifFrame[]; srcWidth: number; srcHeight: number; width: number; height: number; colors: number; loop: boolean };

export type GifOut =
  | { type: 'decoded'; id: number; width: number; height: number; frames: GifFrame[] }
  | { type: 'progress'; id: number; done: number; total: number }
  | { type: 'encoded'; id: number; bytes: Uint8Array<ArrayBuffer> }
  | { type: 'error'; id: number; message: string };

export interface GifEncodeJob {
  frames: GifFrame[];
  srcWidth: number;
  srcHeight: number;
  width: number;
  height: number;
  colors: number;
  loop: boolean;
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
      else if (m.type === 'decoded') job.resolve({ width: m.width, height: m.height, frames: m.frames } satisfies DecodedGif);
      else job.resolve(m.bytes);
    };
  }

  private run<T>(msg: GifIn, transfer: Transferable[], onProgress?: (done: number, total: number) => void): Promise<T> {
    return new Promise((resolve, reject) => {
      this.jobs.set(msg.id, { resolve: resolve as (v: unknown) => void, reject, onProgress });
      this.worker.postMessage(msg, transfer);
    });
  }

  /** Every frame as a full RGBA image. The buffer is transferred. */
  decode(buf: ArrayBuffer): Promise<DecodedGif> {
    return this.run({ type: 'decode', id: ++this.seq, buf }, [buf]);
  }

  /**
   * GIF bytes. The frames' pixels are copied, so the caller keeps its frames; with `give`, they are
   * handed over instead (no copy: half the memory for long clips) and unusable afterwards.
   */
  encode(job: GifEncodeJob, onProgress?: (done: number, total: number) => void, give = false): Promise<Uint8Array<ArrayBuffer>> {
    const frames = give ? job.frames : job.frames.map((f) => ({ rgba: f.rgba.slice(), delay: f.delay }));
    return this.run({ type: 'encode', id: ++this.seq, ...job, frames }, frames.map((f) => f.rgba.buffer), onProgress);
  }

  dispose() { this.worker.terminate(); }
}
