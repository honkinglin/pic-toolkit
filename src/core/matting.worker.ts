/// <reference lib="webworker" />
import { AutoModel, AutoProcessor, RawImage, env, pipeline } from '@huggingface/transformers';
import { fitsCanvas } from './canvas-limit';
import { cleanEdges } from './fringe';
import { MATTING_MAX_SIDE, MATTING_MODELS, ProgressAggregator, STALL_MS, probeMs, reachable, useOwnOrt, partsFetch, type MattingModelId, type OrtSelf, type WorkerIn, type WorkerOut } from './matting-shared';

env.allowLocalModels = false;

const post = (m: WorkerOut) => (self as unknown as Worker).postMessage(m);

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
async function chooseOrt(own?: OrtSelf) {
  if (ortChosen) return;
  ortChosen = true;
  await useOwnOrt(env.backends.onnx.wasm as Parameters<typeof useOwnOrt>[0], own);
}

async function load(id: MattingModelId, hosts: string[], ortSelf?: OrtSelf) {
  if (loaded?.id === id) { post({ type: 'ready', model: id, device: loaded.device, host: '' }); return; }
  loaded = null;
  await chooseOrt(ortSelf);
  // The site keeps files over the static-host limit (BiRefNet-lite, 115 MB) as parts.
  env.fetch = partsFetch(hosts.find((h) => h.startsWith(location.origin)));
  const repo = MATTING_MODELS[id].repo;
  const errors: string[] = [];
  for (const host of hosts) {
    // A quick probe first, so a blocked host costs seconds, not the full download timeout.
    if (!(await reachable(`${host}${repo}/resolve/main/config.json`, probeMs(host, hosts)))) { errors.push(`${host}: unreachable`); continue; }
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
  const data = new Uint8ClampedArray(rgba.data);
  cleanEdges(data, rgba.width, rgba.height);
  const canvas = new OffscreenCanvas(rgba.width, rgba.height);
  canvas.getContext('2d')!.putImageData(new ImageData(data, rgba.width, rgba.height), 0, 0);
  return canvas.convertToBlob({ type: 'image/png' });
}

/** The photo at the size the model gets, at most. */
async function read(file: Blob): Promise<RawImage> {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, MATTING_MAX_SIDE / Math.max(bmp.width, bmp.height));
  if (!fitsCanvas(bmp.width, bmp.height)) { // too big to read at its own size: draw it smaller
    const w = Math.round(bmp.width * k), h = Math.round(bmp.height * k);
    const g = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(bmp, 0, 0, w, h);
    bmp.close();
    return new RawImage(g.getImageData(0, 0, w, h).data, w, h, 4);
  }
  bmp.close();
  const img = await RawImage.fromBlob(file);
  return k < 1 ? img.resize(Math.round(img.width * k), Math.round(img.height * k)) : img;
}

async function run(id: number, file: Blob) {
  if (!loaded) throw new Error('Model not loaded');
  const out = await loaded.run(await read(file));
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
