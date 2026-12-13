/** Main-thread handle for the object-eraser worker (MI-GAN via ONNX Runtime Web). */
import { modelHosts, ortSelf, type OrtSelf } from './ai-hosts';

/** MI-GAN 512 Places2, "pipeline v2" ONNX export (MIT, Picsart AI Research). */
export const INPAINT_MODEL = 'andraniksargsyan/migan/resolve/main/migan_pipeline_v2.onnx';
export const INPAINT_MODEL_BYTES = 28_079_181;
export const INPAINT_MODEL_MB = 27;
export const INPAINT_LICENSE = 'MIT';

export type InpaintIn =
  | { type: 'load'; hosts: string[]; ortSelf?: OrtSelf }
  /** `rgba` is the area's pixels, `mask` its RGBA paint (same size); both are transferred. */
  | { type: 'run'; id: number; rgba: Uint8ClampedArray<ArrayBuffer>; mask: Uint8ClampedArray<ArrayBuffer>; width: number; height: number; grow: number };

export type InpaintOut =
  | { type: 'progress'; loaded: number; total: number }
  | { type: 'ready' }
  | { type: 'result'; id: number; rgba: Uint8ClampedArray<ArrayBuffer>; ms: number }
  | { type: 'error'; id?: number; message: string };

export class Inpainter {
  private worker = new Worker(new URL('./inpaint.worker.ts', import.meta.url), { type: 'module' });
  private seq = 0;
  private runs = new Map<number, { resolve(d: Uint8ClampedArray<ArrayBuffer>): void; reject(e: Error): void }>();
  private loading: { resolve(): void; reject(e: Error): void; onProgress?: (loaded: number, total: number) => void } | null = null;

  constructor() {
    this.worker.onmessage = (e: MessageEvent<InpaintOut>) => {
      const m = e.data;
      if (m.type === 'progress') this.loading?.onProgress?.(m.loaded, m.total);
      else if (m.type === 'ready') { this.loading?.resolve(); this.loading = null; }
      else if (m.type === 'result') { this.runs.get(m.id)?.resolve(m.rgba); this.runs.delete(m.id); }
      else if (m.id !== undefined) { this.runs.get(m.id)?.reject(new Error(m.message)); this.runs.delete(m.id); }
      else { this.loading?.reject(new Error(m.message)); this.loading = null; }
    };
  }

  load(onProgress?: (loaded: number, total: number) => void): Promise<void> {
    return new Promise((resolve, reject) => {
      this.loading = { resolve, reject, onProgress };
      this.worker.postMessage({ type: 'load', hosts: modelHosts(), ortSelf: ortSelf() } satisfies InpaintIn);
    });
  }

  /**
   * Fill the painted part of an area. `area` holds its pixels and `mask` the paint at the same size
   * (painted = alpha ≥ MASK_ON); `grow` widens the hole by that many pixels. Returns the area's new pixels.
   */
  fill(area: ImageData, mask: ImageData, grow: number): Promise<Uint8ClampedArray<ArrayBuffer>> {
    return new Promise((resolve, reject) => {
      const id = ++this.seq;
      this.runs.set(id, { resolve, reject });
      const rgba = area.data.slice(), paint = mask.data.slice();
      this.worker.postMessage(
        { type: 'run', id, rgba, mask: paint, width: area.width, height: area.height, grow } satisfies InpaintIn,
        [rgba.buffer, paint.buffer],
      );
    });
  }

  dispose() { this.worker.terminate(); }
}
