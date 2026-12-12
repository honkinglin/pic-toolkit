/** Main-thread handle for the OCR worker (PaddleOCR PP-OCRv4 via ONNX Runtime Web). */
import { modelHosts, ortSelf, type OrtSelf } from './ai-hosts';
import type { OcrLine } from './ocr';

/** PP-OCRv4 mobile models (Apache-2.0), Chinese + English, as converted by RapidOCR. */
export const OCR_MODELS = {
  det: 'SWHL/RapidOCR/resolve/main/PP-OCRv4/ch_PP-OCRv4_det_infer.onnx',
  rec: 'SWHL/RapidOCR/resolve/main/PP-OCRv4/ch_PP-OCRv4_rec_infer.onnx',
} as const;
export const OCR_MODEL_MB = 16;
export const OCR_LICENSE = 'Apache-2.0';

export type OcrIn =
  | { type: 'load'; hosts: string[]; ortSelf?: OrtSelf }
  | { type: 'run'; id: number; image: ImageBitmap };

export type OcrOut =
  | { type: 'progress'; loaded: number; total: number }
  | { type: 'ready' }
  | { type: 'step'; id: number; done: number; total: number }
  | { type: 'result'; id: number; lines: OcrLine[]; ms: number }
  | { type: 'error'; id?: number; message: string };

export class Ocr {
  private worker = new Worker(new URL('./ocr.worker.ts', import.meta.url), { type: 'module' });
  private seq = 0;
  private runs = new Map<number, { resolve(l: OcrLine[]): void; reject(e: Error): void; onStep?: (done: number, total: number) => void }>();
  private loading: { resolve(): void; reject(e: Error): void; onProgress?: (loaded: number, total: number) => void } | null = null;

  constructor() {
    this.worker.onmessage = (e: MessageEvent<OcrOut>) => {
      const m = e.data;
      if (m.type === 'progress') this.loading?.onProgress?.(m.loaded, m.total);
      else if (m.type === 'ready') { this.loading?.resolve(); this.loading = null; }
      else if (m.type === 'step') this.runs.get(m.id)?.onStep?.(m.done, m.total);
      else if (m.type === 'result') { this.runs.get(m.id)?.resolve(m.lines); this.runs.delete(m.id); }
      else if (m.id !== undefined) { this.runs.get(m.id)?.reject(new Error(m.message)); this.runs.delete(m.id); }
      else { this.loading?.reject(new Error(m.message)); this.loading = null; }
    };
  }

  load(onProgress?: (loaded: number, total: number) => void): Promise<void> {
    return new Promise((resolve, reject) => {
      this.loading = { resolve, reject, onProgress };
      this.worker.postMessage({ type: 'load', hosts: modelHosts(), ortSelf: ortSelf() } satisfies OcrIn);
    });
  }

  /** Lines in reading order, boxes in the image's pixels. The bitmap is transferred (unusable after). */
  recognize(image: ImageBitmap, onStep?: (done: number, total: number) => void): Promise<OcrLine[]> {
    return new Promise((resolve, reject) => {
      const id = ++this.seq;
      this.runs.set(id, { resolve, reject, onStep });
      this.worker.postMessage({ type: 'run', id, image } satisfies OcrIn, [image]);
    });
  }

  dispose() { this.worker.terminate(); }
}
