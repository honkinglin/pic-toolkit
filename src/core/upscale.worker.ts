/// <reference lib="webworker" />
import * as ort from 'onnxruntime-web/webgpu';
import { fetchModelFile, ortCdnPaths, useOwnOrt, type OrtSelf } from './ai-hosts';
import { UPSCALE_MODELS, type UpscaleIn, type UpscaleOut } from './upscale-client';
import { bleedTransparent, pasteTile, planTiles, tileTensor, type UpscaleFactor } from './upscale';

const post = (m: UpscaleOut, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);

/** Owned tile size and margin, in input pixels. WebGPU is as fast per pixel at any size, so big tiles; on
 * the CPU smaller ones keep the progress moving. */
const TILE = { webgpu: 192, wasm: 96 } as const;
const PAD = 16;

const sessions = new Map<UpscaleFactor, ort.InferenceSession>();
let backend: 'webgpu' | 'wasm' | null = null;
let ortReady: Promise<void> | null = null;

async function load(factor: UpscaleFactor, hosts: string[], own?: OrtSelf) {
  if (!sessions.has(factor)) {
    ortReady ??= (async () => {
      ort.env.wasm.wasmPaths = ortCdnPaths(ort.env.versions.web);
      await useOwnOrt(ort.env.wasm as Parameters<typeof useOwnOrt>[0], own);
    })();
    await ortReady;
    const m = UPSCALE_MODELS[factor];
    const bytes = await fetchModelFile(m.path, hosts, (loaded, total) => post({ type: 'progress', loaded, total }), m.bytes);
    backend ??= (await (navigator as unknown as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu?.requestAdapter().catch(() => null)) ? 'webgpu' : 'wasm';
    let s: ort.InferenceSession;
    try {
      s = await ort.InferenceSession.create(bytes, { executionProviders: [backend], graphOptimizationLevel: 'all' });
    } catch (e) {
      if (backend !== 'webgpu') throw e;
      console.warn('WebGPU session failed, using WASM', e);
      backend = 'wasm';
      s = await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
    }
    sessions.set(factor, s);
  }
  post({ type: 'ready', backend: backend! });
}

async function run(m: Extract<UpscaleIn, { type: 'run' }>) {
  const s = sessions.get(m.factor);
  if (!s) throw new Error('Model not loaded');
  const t0 = performance.now();
  const f = m.factor, { width: w, height: h, rgba } = m, ow = w * f, oh = h * f;
  const out = new Uint8ClampedArray(ow * oh * 4);
  let opaque = true;
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] !== 255) { opaque = false; break; }
  // The model sees colour only: keep alpha aside, and give transparent pixels their neighbours' colour.
  const alpha = opaque ? null : rgba.slice();
  if (!opaque) bleedTransparent(rgba, w, h);
  const tiles = planTiles(w, h, TILE[backend ?? 'wasm'], PAD);
  post({ type: 'tiles', id: m.id, done: 0, total: tiles.length });
  for (const [i, t] of tiles.entries()) {
    const x = tileTensor(rgba, w, t);
    const r = await s.run({ [s.inputNames[0]!]: new ort.Tensor('float32', x.data, [1, 3, x.h, x.w]) });
    const y = r[s.outputNames[0]!]!;
    pasteTile((await y.getData()) as Float32Array, x.w * f, x.h * f, t, f, out, ow);
    y.dispose();
    post({ type: 'tiles', id: m.id, done: i + 1, total: tiles.length });
  }
  // Alpha is scaled the ordinary way.
  if (!alpha) for (let i = 3; i < out.length; i += 4) out[i] = 255;
  else {
    const a = new Uint8ClampedArray(w * h * 4);
    for (let i = 3; i < alpha.length; i += 4) { a[i - 3] = a[i - 2] = a[i - 1] = alpha[i]!; a[i] = 255; }
    const src = new OffscreenCanvas(w, h), dst = new OffscreenCanvas(ow, oh);
    src.getContext('2d')!.putImageData(new ImageData(a, w, h), 0, 0);
    const g = dst.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(src, 0, 0, ow, oh);
    const big = g.getImageData(0, 0, ow, oh).data;
    for (let i = 3; i < out.length; i += 4) out[i] = big[i - 3]!;
  }
  post({ type: 'result', id: m.id, rgba: out, width: ow, height: oh, ms: Math.round(performance.now() - t0) }, [out.buffer]);
}

self.onmessage = async (e: MessageEvent<UpscaleIn>) => {
  const m = e.data;
  try {
    if (m.type === 'load') await load(m.factor, m.hosts, m.ortSelf);
    else await run(m);
  } catch (err) {
    post({ type: 'error', id: m.type === 'run' ? m.id : undefined, message: String((err as Error)?.message ?? err) });
  }
};
