/// <reference lib="webworker" />
import * as ort from 'onnxruntime-web/webgpu';
import { ORT_MJS, ORT_WASM, fetchModelFile, useOwnOrt, type OrtSelf } from './ai-hosts';
import { OCR_MODELS, type OcrIn, type OcrOut } from './ocr-client';
import { OCR_REC_HEIGHT, ctcDecode, dbBoxes, detSize, detTensor, onnxMetadata, readingRows, recTensor, rectQuad, scaleQuad, type OcrLine } from './ocr';
import type { Pixels } from './scan';

const post = (m: OcrOut) => (self as unknown as Worker).postMessage(m);

/** Longest side kept for cropping lines; larger photos are scaled down first. */
const MAX_SRC = 4096;
/** Lines recognised with less confidence than this are dropped (mostly noise, not text). */
const MIN_SCORE = 0.5;

let det: ort.InferenceSession | null = null;
let rec: ort.InferenceSession | null = null;
let chars: string[] = [];

/** Same choice as transformers.js: the asyncify build, except old Safari without WebGPU. */
function ortCdn() {
  const ua = navigator.userAgent;
  const safari = /Version\/(\d+)[\d.]*.*Safari/.exec(ua);
  const oldSafari = !!safari && !/Chrome|Chromium|Edg/.test(ua) && Number(safari[1]) < 26 && !('gpu' in navigator);
  const base = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ort.env.versions.web}/dist/`;
  return oldSafari
    ? { mjs: `${base}ort-wasm-simd-threaded.mjs`, wasm: `${base}ort-wasm-simd-threaded.wasm` }
    : { mjs: `${base}${ORT_MJS}`, wasm: `${base}${ORT_WASM}` };
}

async function load(hosts: string[], own?: OrtSelf) {
  if (det && rec) { post({ type: 'ready' }); return; }
  ort.env.wasm.wasmPaths = ortCdn();
  await useOwnOrt(ort.env.wasm as Parameters<typeof useOwnOrt>[0], own);
  const prog = { det: [0, 0], rec: [0, 0] };
  const report = () => post({ type: 'progress', loaded: prog.det[0]! + prog.rec[0]!, total: prog.det[1]! + prog.rec[1]! });
  const [detBytes, recBytes] = await Promise.all([
    fetchModelFile(OCR_MODELS.det, hosts, (l, t) => { prog.det = [l, t]; report(); }),
    fetchModelFile(OCR_MODELS.rec, hosts, (l, t) => { prog.rec = [l, t]; report(); }),
  ]);
  const dict = onnxMetadata(recBytes).character;
  if (!dict) throw new Error('Recognition model has no character list');
  chars = [...dict.split(/\r?\n/), ' '];
  const opts: ort.InferenceSession.SessionOptions = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' };
  det = await ort.InferenceSession.create(detBytes, opts);
  rec = await ort.InferenceSession.create(recBytes, opts);
  post({ type: 'ready' });
}

function pixels(image: ImageBitmap, width: number, height: number): Pixels {
  const c = new OffscreenCanvas(width, height);
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(image, 0, 0, width, height);
  return { data: g.getImageData(0, 0, width, height).data, width, height };
}

async function run(id: number, image: ImageBitmap) {
  if (!det || !rec) throw new Error('Model not loaded');
  const t0 = performance.now();
  const k = Math.min(1, MAX_SRC / Math.max(image.width, image.height));
  const src = pixels(image, Math.round(image.width * k), Math.round(image.height * k));
  const ds = detSize(image.width, image.height);
  const small = pixels(image, ds.width, ds.height);
  image.close();

  const detOut = await det.run({ [det.inputNames[0]!]: new ort.Tensor('float32', detTensor(small), [1, 3, ds.height, ds.width]) });
  const prob = detOut[det.outputNames[0]!]!.data as Float32Array;
  const boxes = dbBoxes(prob, ds.width, ds.height);
  const sx = src.width / ds.width, sy = src.height / ds.height;

  const lines: OcrLine[] = [];
  for (let i = 0; i < boxes.length; i++) {
    const quad = scaleQuad(rectQuad(boxes[i]!.rect), sx, sy, src.width, src.height);
    const input = recTensor(src, quad);
    if (input) {
      const out = await rec.run({ [rec.inputNames[0]!]: new ort.Tensor('float32', input.data, [1, 3, OCR_REC_HEIGHT, input.width]) });
      const t = out[rec.outputNames[0]!]!;
      const [, steps, classes] = t.dims as number[];
      const r = ctcDecode(t.data as Float32Array, steps!, classes!, chars);
      const text = r.text.trim();
      if (text && r.score >= MIN_SCORE) {
        lines.push({ quad: quad.map((p) => ({ x: p.x / k, y: p.y / k })) as OcrLine['quad'], text, score: r.score });
      }
    }
    post({ type: 'step', id, done: i + 1, total: boxes.length });
  }
  post({ type: 'result', id, lines: readingRows(lines).flat(), ms: Math.round(performance.now() - t0) });
}

self.onmessage = async (e: MessageEvent<OcrIn>) => {
  const m = e.data;
  try {
    if (m.type === 'load') await load(m.hosts, m.ortSelf);
    else await run(m.id, m.image);
  } catch (err) {
    post({ type: 'error', id: m.type === 'run' ? m.id : undefined, message: String((err as Error)?.message ?? err) });
  }
};
