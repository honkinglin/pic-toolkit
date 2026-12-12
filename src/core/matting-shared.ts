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

/** Public model hosts. The site's own copy (see scripts/models.mjs) goes between them. */
export const HF_HOST = 'https://huggingface.co/';
export const HF_MIRROR = 'https://hf-mirror.com/';
export const DEFAULT_MODEL_HOSTS = [HF_HOST, HF_MIRROR];

/** Probe timeout: how long to wait for a host before trying the next one. */
export const PROBE_MS = 5000;

/** Does `url` answer within `ms`? Used to skip hosts that are blocked or down. */
export async function reachable(url: string, ms = PROBE_MS): Promise<boolean> {
  try {
    const r = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(ms) });
    return r.ok;
  } catch {
    return false;
  }
}

/** Longest side fed to the model; larger photos are downscaled first. */
export const MATTING_MAX_SIDE = 2048;

/**
 * The site's copy of ONNX Runtime (used when jsDelivr is unreachable): `base` holds the loader .mjs and
 * the .wasm split into `parts` pieces (static hosts cap file size), joined again before use.
 */
export interface OrtSelf { base: string; parts: number }
export const ORT_MJS = 'ort-wasm-simd-threaded.asyncify.mjs';
export const ORT_WASM = 'ort-wasm-simd-threaded.asyncify.wasm';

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
  | { type: 'load'; model: MattingModelId; hosts: string[]; ortSelf?: OrtSelf }
  | { type: 'run'; id: number; file: Blob };

export type WorkerOut =
  | { type: 'progress'; loaded: number; total: number }
  | { type: 'ready'; model: MattingModelId; device: string; host: string }
  | { type: 'result'; id: number; blob: Blob }
  | { type: 'error'; id?: number; message: string };
