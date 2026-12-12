/// <reference lib="webworker" />
import { AutoModel, AutoProcessor, RawImage, env, pipeline } from '@huggingface/transformers';
import { MATTING_MAX_SIDE, MATTING_MODELS, ORT_MJS, ORT_WASM, ProgressAggregator, reachable, type MattingModelId, type OrtSelf, type WorkerIn, type WorkerOut } from './matting-shared';

env.allowLocalModels = false;

const post = (m: WorkerOut) => (self as unknown as Worker).postMessage(m);
const STALL_MS = 20_000;

interface Loaded { id: MattingModelId; device: string; run(img: RawImage): Promise<RawImage> }
let loaded: Loaded | null = null;

async function build(id: MattingModelId, progress_callback: (e: any) => void): Promise<Loaded> {
  const info = MATTING_MODELS[id];
  if (id === 'portrait') {
    const seg: any = await pipeline('background-removal', info.repo, { dtype: 'fp32', device: 'wasm', progress_callback });
    return { id, device: 'wasm', run: (img) => seg(img) };
  }
  const model: any = await AutoModel.from_pretrained(info.repo, { dtype: 'fp16', device: 'webgpu', progress_callback });
  const processor: any = await AutoProcessor.from_pretrained(info.repo, { progress_callback });
  return {
    id, device: 'webgpu',
    async run(img) {
      const { pixel_values } = await processor(img);
      const { output_image } = await model({ input_image: pixel_values });
      const mask = await RawImage.fromTensor(output_image[0].sigmoid().mul(255).to('uint8')).resize(img.width, img.height);
      const out = img.clone().rgb();
      out.putAlpha(mask);
      return out;
    },
  };
}

/** One attempt against one host; rejects if no bytes arrive for STALL_MS. */
function attempt(id: MattingModelId, host: string, agg: ProgressAggregator): Promise<Loaded> {
  env.remoteHost = host;
  return new Promise((resolve, reject) => {
    let timer = setTimeout(() => reject(new Error(`No response from ${host}`)), STALL_MS);
    const bump = () => { clearTimeout(timer); timer = setTimeout(() => reject(new Error(`Download stalled (${host})`)), STALL_MS); };
    const progress_callback = (e: any) => {
      bump();
      if (e.status === 'progress' && e.total) {
        const t = agg.update(e.file, e.loaded, e.total);
        post({ type: 'progress', ...t });
      }
    };
    build(id, progress_callback).then(
      (r) => { clearTimeout(timer); resolve(r); },
      (e) => { clearTimeout(timer); reject(e); },
    );
  });
}

let ortChosen = false;
/**
 * transformers.js loads ONNX Runtime from jsDelivr. If that is unreachable, use the site's copy instead:
 * the loader by URL and the joined .wasm parts as `wasmBinary`. Only for the build the site ships
 * (old Safari without WebGPU uses another one and keeps the CDN).
 */
async function chooseOrt(own?: OrtSelf) {
  if (ortChosen || !own) return;
  ortChosen = true;
  const wasm = env.backends.onnx.wasm as { wasmPaths?: { mjs?: string } | string; wasmBinary?: ArrayBuffer } | undefined;
  const cdn = typeof wasm?.wasmPaths === 'object' ? wasm.wasmPaths.mjs : undefined;
  if (!wasm || !cdn?.endsWith(ORT_MJS) || (await reachable(cdn))) return;
  const parts = await Promise.all(Array.from({ length: own.parts }, async (_, i) => {
    const r = await fetch(`${own.base}${ORT_WASM}.${i}`);
    if (!r.ok) throw new Error(`ONNX Runtime part ${i}: HTTP ${r.status}`);
    return new Uint8Array(await r.arrayBuffer());
  }));
  const bin = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  parts.reduce((o, p) => (bin.set(p, o), o + p.length), 0);
  // No `wasm` URL: transformers.js then leaves our binary alone instead of fetching its own.
  wasm.wasmPaths = { mjs: `${own.base}${ORT_MJS}` };
  wasm.wasmBinary = bin.buffer;
}

async function load(id: MattingModelId, hosts: string[], ortSelf?: OrtSelf) {
  if (loaded?.id === id) { post({ type: 'ready', model: id, device: loaded.device, host: '' }); return; }
  loaded = null;
  await chooseOrt(ortSelf);
  const repo = MATTING_MODELS[id].repo;
  const errors: string[] = [];
  for (const host of hosts) {
    // A quick probe first, so a blocked host costs seconds, not the full download timeout.
    if (!(await reachable(`${host}${repo}/resolve/main/config.json`))) { errors.push(`${host}: unreachable`); continue; }
    try {
      loaded = await attempt(id, host, new ProgressAggregator());
      post({ type: 'ready', model: id, device: loaded.device, host });
      return;
    } catch (e) { errors.push(`${host}: ${(e as Error)?.message ?? e}`); }
  }
  throw new Error(`Model download failed (${errors.join('; ')})`);
}

async function toPng(img: RawImage): Promise<Blob> {
  const rgba = img.channels === 4 ? img : img.rgba();
  const canvas = new OffscreenCanvas(rgba.width, rgba.height);
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(rgba.data), rgba.width, rgba.height), 0, 0);
  return canvas.convertToBlob({ type: 'image/png' });
}

async function run(id: number, file: Blob) {
  if (!loaded) throw new Error('Model not loaded');
  let img = await RawImage.fromBlob(file);
  const k = Math.min(1, MATTING_MAX_SIDE / Math.max(img.width, img.height));
  if (k < 1) img = await img.resize(Math.round(img.width * k), Math.round(img.height * k));
  const out = await loaded.run(img);
  post({ type: 'result', id, blob: await toPng(out) });
}

self.onmessage = async (e: MessageEvent<WorkerIn>) => {
  const m = e.data;
  try {
    if (m.type === 'load') await load(m.model, m.hosts, m.ortSelf);
    else await run(m.id, m.file);
  } catch (err) {
    post({ type: 'error', id: m.type === 'run' ? m.id : undefined, message: String((err as Error)?.message ?? err) });
  }
};
