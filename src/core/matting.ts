import { HF_HOST, HF_MIRROR, type MattingModelId, type WorkerOut } from './matting-shared';

export * from './matting-shared';

const selfUrl = (path: string | undefined) => (path && typeof location !== 'undefined' ? new URL(path, location.origin).href : undefined);

/**
 * Where model files come from, in order: huggingface.co, the site's own copy (built in by
 * scripts/models.mjs; reachable wherever the site is), then the hf-mirror.com community mirror.
 */
export function modelHosts(): string[] {
  const own = selfUrl(import.meta.env.PUBLIC_MODEL_HOST);
  return own ? [HF_HOST, own, HF_MIRROR] : [HF_HOST, HF_MIRROR];
}

export const hasWebGpu = (): boolean => typeof navigator !== 'undefined' && 'gpu' in navigator;

/** Main-thread handle for the background-removal worker. One model is loaded at a time. */
export class Matter {
  private worker = new Worker(new URL('./matting.worker.ts', import.meta.url), { type: 'module' });
  private seq = 0;
  private runs = new Map<number, { resolve(b: Blob): void; reject(e: Error): void }>();
  private loading: { resolve(r: { device: string; host: string }): void; reject(e: Error): void; onProgress?: (loaded: number, total: number) => void } | null = null;

  constructor() {
    this.worker.onmessage = (e: MessageEvent<WorkerOut>) => {
      const m = e.data;
      if (m.type === 'progress') this.loading?.onProgress?.(m.loaded, m.total);
      else if (m.type === 'ready') { this.loading?.resolve({ device: m.device, host: m.host }); this.loading = null; }
      else if (m.type === 'result') { this.runs.get(m.id)?.resolve(m.blob); this.runs.delete(m.id); }
      else if (m.id !== undefined) { this.runs.get(m.id)?.reject(new Error(m.message)); this.runs.delete(m.id); }
      else { this.loading?.reject(new Error(m.message)); this.loading = null; }
    };
  }

  load(model: MattingModelId, onProgress?: (loaded: number, total: number) => void, hosts = modelHosts()) {
    return new Promise<{ device: string; host: string }>((resolve, reject) => {
      this.loading = { resolve, reject, onProgress };
      const base = selfUrl(import.meta.env.PUBLIC_ORT_BASE);
      const ortSelf = base ? { base, parts: Number(import.meta.env.PUBLIC_ORT_PARTS) } : undefined;
      this.worker.postMessage({ type: 'load', model, hosts, ortSelf });
    });
  }

  /** Returns a full-size PNG with an alpha channel. */
  remove(file: Blob): Promise<Blob> {
    return new Promise((resolve, reject) => {
      const id = ++this.seq;
      this.runs.set(id, { resolve, reject });
      this.worker.postMessage({ type: 'run', id, file });
    });
  }

  dispose() { this.worker.terminate(); }
}
