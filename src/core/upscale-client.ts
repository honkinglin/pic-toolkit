/** Main-thread handle for the AI upscaling worker (Swin2SR via ONNX Runtime Web). */
import { modelHosts, ortSelf, type OrtSelf } from './ai-hosts';
import type { UpscaleFactor } from './upscale';

/** Swin2SR (Apache-2.0), ONNX exports by Xenova. */
export const UPSCALE_MODELS: Record<UpscaleFactor, { path: string; bytes: number; mb: number }> = {
  /** Lightweight ×2: faithful, small and fast. */
  2: { path: 'Xenova/swin2SR-lightweight-x2-64/resolve/main/onnx/model.onnx', bytes: 8_078_888, mb: 8 },
  /** Real-world ×4 (trained on BSRGAN degradations): sharper, smooths fine texture. */
  4: { path: 'Xenova/swin2SR-realworld-sr-x4-64-bsrgan-psnr/resolve/main/onnx/model.onnx', bytes: 52_772_645, mb: 50 },
};
export const UPSCALE_LICENSE = 'Apache-2.0';

export type UpscaleBackend = 'webgpu' | 'wasm';

export type UpscaleIn =
  | { type: 'load'; factor: UpscaleFactor; hosts: string[]; ortSelf?: OrtSelf }
  | { type: 'run'; id: number; factor: UpscaleFactor; rgba: Uint8ClampedArray<ArrayBuffer>; width: number; height: number };

export type UpscaleOut =
  | { type: 'progress'; loaded: number; total: number }
  | { type: 'ready'; backend: UpscaleBackend }
  | { type: 'tiles'; id: number; done: number; total: number }
  | { type: 'result'; id: number; rgba: Uint8ClampedArray<ArrayBuffer>; width: number; height: number; ms: number }
  | { type: 'error'; id?: number; message: string };

/** Does this browser offer a WebGPU adapter? (The worker decides for itself; this is for the UI.) */
export async function webGpuAvailable(): Promise<boolean> {
  const gpu = (navigator as unknown as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
  return !!(gpu && (await gpu.requestAdapter().catch(() => null)));
}

type Run = { resolve(d: ImageData): void; reject(e: Error): void; onTiles?: (done: number, total: number) => void };

export class Upscaler {
  private worker = new Worker(new URL('./upscale.worker.ts', import.meta.url), { type: 'module' });
  private seq = 0;
  private runs = new Map<number, Run>();
  private loading: { resolve(b: UpscaleBackend): void; reject(e: Error): void; onProgress?: (loaded: number, total: number) => void } | null = null;

  constructor() {
    this.worker.onmessage = (e: MessageEvent<UpscaleOut>) => {
      const m = e.data;
      if (m.type === 'progress') this.loading?.onProgress?.(m.loaded, m.total);
      else if (m.type === 'ready') { this.loading?.resolve(m.backend); this.loading = null; }
      else if (m.type === 'tiles') this.runs.get(m.id)?.onTiles?.(m.done, m.total);
      else if (m.type === 'result') { this.runs.get(m.id)?.resolve(new ImageData(m.rgba, m.width, m.height)); this.runs.delete(m.id); }
      else if (m.id !== undefined) { this.runs.get(m.id)?.reject(new Error(m.message)); this.runs.delete(m.id); }
      else { this.loading?.reject(new Error(m.message)); this.loading = null; }
    };
  }

  /** Download (or reuse) the model for `factor`; resolves with the backend it runs on. */
  load(factor: UpscaleFactor, onProgress?: (loaded: number, total: number) => void): Promise<UpscaleBackend> {
    return new Promise((resolve, reject) => {
      this.loading = { resolve, reject, onProgress };
      this.worker.postMessage({ type: 'load', factor, hosts: modelHosts(), ortSelf: ortSelf() } satisfies UpscaleIn);
    });
  }

  /** Upscale an image by `factor` (its model must be loaded). */
  run(image: ImageData, factor: UpscaleFactor, onTiles?: (done: number, total: number) => void): Promise<ImageData> {
    return new Promise((resolve, reject) => {
      const id = ++this.seq;
      this.runs.set(id, { resolve, reject, onTiles });
      const rgba = image.data.slice();
      this.worker.postMessage({ type: 'run', id, factor, rgba, width: image.width, height: image.height } satisfies UpscaleIn, [rgba.buffer]);
    });
  }

  /** Stop everything (also how a run is cancelled: make a new Upscaler afterwards). */
  dispose() {
    this.worker.terminate();
    const err = new Error('cancelled');
    for (const r of this.runs.values()) r.reject(err);
    this.runs.clear();
    this.loading?.reject(err); this.loading = null;
  }
}
