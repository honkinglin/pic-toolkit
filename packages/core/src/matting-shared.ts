/** Shared (worker + main thread) definitions for background removal. */
export type MattingModelId = 'portrait' | 'general';

export interface MattingModelInfo {
  id: MattingModelId;
  repo: string;
  /** Approximate download size in MB, for UI. */
  sizeMB: number;
  license: string;
  /** Needs a WebGPU-capable browser (fp16 weights). */
  webgpu: boolean;
}

export const MATTING_MODELS: Record<MattingModelId, MattingModelInfo> = {
  // MODNet (fp32; the q8 build leaves visible halos): fast, trained for people. Apache-2.0.
  portrait: { id: 'portrait', repo: 'Xenova/modnet', sizeMB: 26, license: 'Apache-2.0', webgpu: false },
  // BiRefNet-lite: general objects, much better edges. MIT.
  general: { id: 'general', repo: 'onnx-community/BiRefNet_lite-ONNX', sizeMB: 115, license: 'MIT', webgpu: true },
};

/** Hosts tried in order. The second is a community mirror that is reachable where huggingface.co is not. */
export const DEFAULT_MODEL_HOSTS = ['https://huggingface.co/', 'https://hf-mirror.com/'];

/** Longest side fed to the model; larger photos are downscaled first. */
export const MATTING_MAX_SIDE = 2048;

/** Sums per-file download progress into one byte counter. */
export class ProgressAggregator {
  private files = new Map<string, { loaded: number; total: number }>();
  update(file: string, loaded: number, total: number) {
    this.files.set(file, { loaded, total });
    return this.totals();
  }
  totals() {
    let loaded = 0, total = 0;
    for (const f of this.files.values()) { loaded += f.loaded; total += f.total; }
    return { loaded, total };
  }
  reset() { this.files.clear(); }
}

export type WorkerIn =
  | { type: 'load'; model: MattingModelId; hosts: string[] }
  | { type: 'run'; id: number; file: Blob };

export type WorkerOut =
  | { type: 'progress'; loaded: number; total: number }
  | { type: 'ready'; model: MattingModelId; device: string; host: string }
  | { type: 'result'; id: number; blob: Blob }
  | { type: 'error'; id?: number; message: string };
