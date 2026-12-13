/// <reference lib="webworker" />
import * as ort from 'onnxruntime-web/webgpu';
import { fetchModelFile, ortCdnPaths, useOwnOrt, type OrtSelf } from './ai-hosts';
import { INPAINT_MODEL, INPAINT_MODEL_BYTES, type InpaintIn, type InpaintOut } from './inpaint-client';
import { holeMask, pasteFill, planarRgb } from './inpaint';

const post = (m: InpaintOut, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);

let session: ort.InferenceSession | null = null;

async function load(hosts: string[], own?: OrtSelf) {
  if (session) { post({ type: 'ready' }); return; }
  ort.env.wasm.wasmPaths = ortCdnPaths(ort.env.versions.web);
  await useOwnOrt(ort.env.wasm as Parameters<typeof useOwnOrt>[0], own);
  const bytes = await fetchModelFile(INPAINT_MODEL, hosts, (loaded, total) => post({ type: 'progress', loaded, total }), INPAINT_MODEL_BYTES);
  session = await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  post({ type: 'ready' });
}

async function run(m: Extract<InpaintIn, { type: 'run' }>) {
  if (!session) throw new Error('Model not loaded');
  const t0 = performance.now();
  const { width: w, height: h, rgba } = m;
  const mask = holeMask(m.mask, w, h, m.grow);
  const out = await session.run({
    image: new ort.Tensor('uint8', planarRgb(rgba, w, h), [1, 3, h, w]),
    mask: new ort.Tensor('uint8', mask, [1, 1, h, w]),
  });
  pasteFill(rgba, out.result!.data as Uint8Array, mask, w, h);
  post({ type: 'result', id: m.id, rgba, ms: Math.round(performance.now() - t0) }, [rgba.buffer]);
}

self.onmessage = async (e: MessageEvent<InpaintIn>) => {
  const m = e.data;
  try {
    if (m.type === 'load') await load(m.hosts, m.ortSelf);
    else await run(m);
  } catch (err) {
    post({ type: 'error', id: m.type === 'run' ? m.id : undefined, message: String((err as Error)?.message ?? err) });
  }
};
