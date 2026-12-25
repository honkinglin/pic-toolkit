/** File → GIF or animated WebP, frames, timing and repeats kept. One file at a time: frames take a lot of memory. */
import type { ConvertOptions, ConvertResult } from './convert';
import { GifWorker, type AnimationFormat } from './gif-client';
import { prepareSource } from './image';
import { abortError } from './pool';
import { targetSize } from './target';

let last: Promise<unknown> = Promise.resolve();

export function convertAnimated(file: File, format: AnimationFormat, opts: Omit<ConvertOptions, 'format'>): Promise<ConvertResult> {
  const run = last.then(() => convertOne(file, format, opts));
  last = run.catch(() => {});
  return run;
}

async function convertOne(file: File, format: AnimationFormat, opts: Omit<ConvertOptions, 'format'>): Promise<ConvertResult> {
  const { signal } = opts;
  if (signal?.aborted) throw abortError();
  opts.onStart?.();
  // A worker per file: it gives its memory back, and cancelling can simply end it.
  const worker = new GifWorker();
  let cancel = () => {};
  const cancelled = new Promise<never>((_, reject) => { cancel = () => reject(abortError()); });
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    const work = async (): Promise<ConvertResult> => {
      const src = await worker.decode(await (await prepareSource(file, opts.svgSize)).arrayBuffer());
      const [width, height] = targetSize(src.width, src.height, opts.width, opts.height);
      const r = await worker.encode({ frames: src.frames, srcWidth: src.width, srcHeight: src.height, width, height, format, quality: opts.quality, lossless: opts.lossless, plays: src.plays, maxBytes: opts.maxBytes }, undefined, true);
      return { blob: new Blob([r.bytes], { type: `image/${format}` }), width: r.width, height: r.height, extension: format, quality: r.quality, fits: r.fits };
    };
    return await Promise.race([work(), cancelled]);
  } finally {
    signal?.removeEventListener('abort', cancel);
    worker.dispose();
  }
}
