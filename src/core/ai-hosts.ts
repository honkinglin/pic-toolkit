/**
 * Where the AI tools get their files, with fallbacks for regions where the public hosts are blocked:
 *   model files:  huggingface.co → the site itself (/models/hf/<rev>/, see scripts/models.mjs)
 *   ONNX Runtime: cdn.jsdelivr.net → the site itself (/ort/<version>/, the .wasm in parts)
 * Shared by the background-removal and OCR workers.
 */

export const HF_HOST = 'https://huggingface.co/';
// hf-mirror.com is not used: it answers browsers outside China with a redirect to huggingface.co that has
// no CORS header, so a page can never read it, and every model is on the site itself anyway.

/** Probe timeout: how long to wait for a host before trying the next one. */
export const PROBE_MS = 5000;
/** A download that receives no bytes for this long is abandoned. */
export const STALL_MS = 20_000;

/** The last host gets as long as a download: with nothing left to try, giving up early only fails on slow connections. */
export const probeMs = (host: string, hosts: string[]) => (host === hosts[hosts.length - 1] ? STALL_MS : PROBE_MS);

/** Does `url` answer within `ms`? Used to skip hosts that are blocked or down. */
export async function reachable(url: string, ms = PROBE_MS): Promise<boolean> {
  try {
    const r = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(ms) });
    return r.ok;
  } catch {
    return false;
  }
}

/**
 * The site's copy of ONNX Runtime: `base` holds the loader .mjs and the .wasm split into `parts` pieces
 * (static hosts cap file size), joined again before use.
 */
export interface OrtSelf { base: string; parts: number }
export const ORT_MJS = 'ort-wasm-simd-threaded.asyncify.mjs';
export const ORT_WASM = 'ort-wasm-simd-threaded.asyncify.wasm';

/**
 * jsDelivr paths of the ONNX Runtime build to load, the same choice transformers.js makes: the asyncify
 * build, except old Safari without WebGPU (which gets the plain build and has no self-hosted fallback).
 */
export function ortCdnPaths(version: string | undefined): { mjs: string; wasm: string } {
  const ua = navigator.userAgent;
  const safari = /Version\/(\d+)[\d.]*.*Safari/.exec(ua);
  const oldSafari = !!safari && !/Chrome|Chromium|Edg/.test(ua) && Number(safari[1]) < 26 && !('gpu' in navigator);
  const base = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${version}/dist/`;
  return oldSafari
    ? { mjs: `${base}ort-wasm-simd-threaded.mjs`, wasm: `${base}ort-wasm-simd-threaded.wasm` }
    : { mjs: `${base}${ORT_MJS}`, wasm: `${base}${ORT_WASM}` };
}

const selfUrl =(path: string | undefined) => (path && typeof location !== 'undefined' ? new URL(path, location.origin).href : undefined);

/** Model hosts in the order to try them (main thread; pass the result to a worker). */
export function modelHosts(): string[] {
  const own = selfUrl(import.meta.env.PUBLIC_MODEL_HOST);
  return own ? [HF_HOST, own] : [HF_HOST];
}

/** The site's ONNX Runtime copy (main thread; pass the result to a worker). */
export function ortSelf(): OrtSelf | undefined {
  const base = selfUrl(import.meta.env.PUBLIC_ORT_BASE);
  return base ? { base, parts: Number(import.meta.env.PUBLIC_ORT_PARTS) } : undefined;
}

type WasmEnv = { wasmPaths?: { mjs?: string; wasm?: string } | string; wasmBinary?: ArrayBuffer | Uint8Array };

/**
 * If the CDN loader `wasm.wasmPaths.mjs` is unreachable, switch ONNX Runtime to the site's copy: the
 * loader by URL and the joined .wasm parts as `wasmBinary` (with no `wasm` URL, so transformers.js leaves
 * the binary alone instead of fetching its own). Only for the build the site ships (asyncify).
 */
export async function useOwnOrt(wasm: WasmEnv | undefined, own: OrtSelf | undefined): Promise<void> {
  const cdn = typeof wasm?.wasmPaths === 'object' ? wasm.wasmPaths.mjs : undefined;
  if (!wasm || !own || !cdn?.endsWith(ORT_MJS) || (await reachable(cdn))) return;
  const parts = await Promise.all(Array.from({ length: own.parts }, async (_, i) => {
    const r = await fetch(`${own.base}${ORT_WASM}.${i}`);
    if (!r.ok) throw new Error(`ONNX Runtime part ${i}: HTTP ${r.status}`);
    return new Uint8Array(await r.arrayBuffer());
  }));
  const bin = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  parts.reduce((o, p) => (bin.set(p, o), o + p.length), 0);
  wasm.wasmPaths = { mjs: `${own.base}${ORT_MJS}` };
  wasm.wasmBinary = bin.buffer;
}

const MODEL_CACHE = 'pic-toolkit-models';

/** Stream `url` into `chunks`, reporting each chunk's size; aborts when no bytes arrive for STALL_MS. */
async function download(url: string, chunks: Uint8Array[], onChunk: (n: number, total: number) => void): Promise<void> {
  const ctl = new AbortController();
  let timer = setTimeout(() => ctl.abort(), STALL_MS);
  try {
    const res = await fetch(url, { signal: ctl.signal });
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    const total = Number(res.headers.get('content-length')) || 0;
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      clearTimeout(timer); timer = setTimeout(() => ctl.abort(), STALL_MS);
      chunks.push(value);
      onChunk(value.length, total);
    }
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Download `path` (e.g. "SWHL/RapidOCR/resolve/main/x.onnx") from the first host that answers, with
 * progress, and keep it in Cache Storage keyed by path, so switching host never downloads it twice.
 * A host may hold a big file as parts `<path>.0`, `<path>.1`, … instead (the site does, see
 * scripts/models.mjs); `size`, when known, makes the progress total right from the start.
 */
export async function fetchModelFile(path: string, hosts: string[], onProgress?: (loaded: number, total: number) => void, size = 0): Promise<Uint8Array> {
  const key = `https://model-cache.invalid/${path}`;
  const cache = typeof caches !== 'undefined' ? await caches.open(MODEL_CACHE).catch(() => null) : null;
  const hit = await cache?.match(key);
  if (hit) {
    const b = new Uint8Array(await hit.arrayBuffer());
    onProgress?.(b.length, b.length);
    return b;
  }
  const errors: string[] = [];
  for (const host of hosts) {
    const url = `${host}${path}`;
    const ms = probeMs(host, hosts);
    const whole = await reachable(url, ms);
    if (!whole && !(await reachable(`${url}.0`, ms))) { errors.push(`${host}: unreachable`); continue; }
    try {
      const chunks: Uint8Array[] = [];
      let loaded = 0;
      const onChunk = (n: number, total: number) => { loaded += n; onProgress?.(loaded, Math.max(size, total, loaded)); };
      if (whole) await download(url, chunks, onChunk);
      else for (let i = 0; i === 0 || (await reachable(`${url}.${i}`, STALL_MS)); i++) await download(`${url}.${i}`, chunks, (n) => onChunk(n, 0));
      const out = new Uint8Array(loaded);
      chunks.reduce((o, c) => (out.set(c, o), o + c.length), 0);
      if (size && out.length !== size) throw new Error(`got ${out.length} bytes, expected ${size}`);
      await cache?.put(key, new Response(out)).catch(() => undefined);
      return out;
    } catch (e) {
      errors.push(`${host}: ${(e as Error)?.name === 'AbortError' ? 'download stalled' : (e as Error)?.message ?? e}`);
    }
  }
  throw new Error(`Model download failed (${errors.join('; ')})`);
}

/**
 * A `fetch` for transformers.js that also reads files a host keeps as parts `<url>.0`, `<url>.1`, …
 * (the site does for files over the static-host limit, see scripts/models.mjs): when `<url>` is a 404
 * and `<url>.0` exists, the parts are streamed back as one response, with the summed Content-Length so
 * download progress stays right. Only for URLs under `base`; anything else is a plain fetch.
 */
export function partsFetch(base: string | undefined, f: typeof fetch = fetch): typeof fetch {
  return async (input, init) => {
    const res = await f(input, init);
    const url = String(input instanceof Request ? input.url : input);
    if (!base || !url.startsWith(base) || res.status !== 404) return res;
    const sizes: number[] = [];
    for (let i = 0; ; i++) {
      const h = await f(`${url}.${i}`, { method: 'HEAD' }).catch(() => null);
      if (!h?.ok) break;
      sizes.push(Number(h.headers.get('content-length')) || 0);
    }
    if (!sizes.length) return res;
    let i = 0;
    let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
    const body = new ReadableStream<Uint8Array>({
      async pull(ctl) {
        for (;;) {
          if (!reader) {
            if (i === sizes.length) { ctl.close(); return; }
            const r = await f(`${url}.${i++}`, { signal: init?.signal });
            if (!r.ok || !r.body) throw new Error(`${url}.${i - 1}: HTTP ${r.status}`);
            reader = r.body.getReader();
          }
          const { done, value } = await reader.read();
          if (!done) { ctl.enqueue(value); return; }
          reader = null;
        }
      },
      cancel() { return reader?.cancel(); },
    });
    const total = sizes.reduce((a, b) => a + b, 0);
    return new Response(body, { status: 200, headers: total && sizes.every(Boolean) ? { 'Content-Length': String(total) } : {} });
  };
}
