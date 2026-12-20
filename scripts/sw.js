// @ts-nocheck: plain JS; VERSION, PAGES, SHELL and WASM are injected by the build.
/* PicToolkit service worker: makes the site work offline and installable.
 *
 * The build (astro.config.mjs) prepends the constants below and writes this to dist/sw.js:
 *   VERSION  hash of this build's file list
 *   PAGES    every page (clean URLs)
 *   SHELL    scripts, styles, fonts, icons, manifests
 *   WASM     image codecs (WebP, AVIF, MozJPEG, OxiPNG, resize)
 *   All three are cached on the first visit (~6.5 MB compressed), so every tool works offline, export
 *   included. With Data Saver on, only the pages are; the rest when used, or all once the app is installed.
 *
 * Strategy
 *   pages      network first (always the latest deploy), the cached copy when offline or slow
 *   /_astro/   hashed, never change: cache first; files still in the new build are carried over
 *   runtimes   ONNX Runtime, MediaPipe, pdf.js (versioned paths, here or on jsDelivr): cache first,
 *              stored the first time a tool uses them
 *   HEAD       the AI tools probe hosts with HEAD before downloading; offline, a file we (or
 *              transformers.js) already have answers the probe, so cached models still load
 * Model files are not stored here: the AI tools keep them in their own caches.
 *
 * Once active it tells open pages ("activated"): whether everything is cached (the page then says the
 * site works offline, once) and this build's files, so a page from an older build can tell it is out of
 * date and offer to reload (its lazy-loaded files may be gone from the server).
 */
/* global VERSION, PAGES, SHELL, WASM */
const APP = `app-${VERSION}`;
const RUNTIME = 'runtime-v1';
const KNOWN = new Set([...PAGES, ...SHELL, ...WASM]);
/** Serve the cached page if the network hasn't answered by then. */
const SLOW_MS = 4000;

const sameOrigin = (url) => url.origin === self.location.origin;
const isRuntime = (url) =>
  (sameOrigin(url) && /^\/(ort|mediapipe|pdfjs)\//.test(url.pathname)) ||
  (sameOrigin(url) && url.pathname === '/models/face_landmarker-v1.task') ||
  (url.origin === 'https://cdn.jsdelivr.net' && /^\/npm\/[^/]+@\d/.test(url.pathname));

/** Fetch and store `urls`, a few at a time; any failure fails the whole batch. */
async function store(cache, urls, init) {
  const queue = [...urls];
  const worker = async () => {
    for (let u; (u = queue.shift()); ) {
      const res = await fetch(u, init);
      if (!res.ok) throw new Error(`${u}: HTTP ${res.status}`);
      await cache.put(u, res);
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(APP);
    // Hashed files this build shares with the last one are copied, not downloaded again.
    for (const key of await caches.keys()) {
      if (!key.startsWith('app-') || key === APP) continue;
      const old = await caches.open(key);
      for (const req of await old.keys()) {
        const path = new URL(req.url).pathname;
        if (path.startsWith('/_astro/') && KNOWN.has(path)) await cache.put(req, await old.match(req));
      }
    }
    const have = new Set((await cache.keys()).map((r) => new URL(r.url).pathname));
    const saveData = self.navigator.connection?.saveData;
    await store(cache, PAGES, { cache: 'no-cache' });
    if (!saveData) await store(cache, [...SHELL, ...WASM].filter((u) => !have.has(u)));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith('app-') && key !== APP) await caches.delete(key);
    await self.clients.claim();
    const cache = await caches.open(APP);
    const full = (await Promise.all(WASM.map((u) => cache.match(u)))).every(Boolean);
    for (const client of await self.clients.matchAll({ type: 'window' })) client.postMessage({ type: 'activated', full, shell: SHELL });
  })());
});

// "Cache everything" (sent by the page once the app is installed): what Data Saver skipped at install.
self.addEventListener('message', (event) => {
  if (event.data?.type !== 'cache-all') return;
  event.waitUntil((async () => {
    const cache = await caches.open(APP);
    const have = new Set((await cache.keys()).map((r) => new URL(r.url).pathname));
    let ok = true;
    try { await store(cache, [...SHELL, ...WASM].filter((u) => !have.has(u))); } catch { ok = false; }
    event.source?.postMessage({ type: 'cache-all', ok });
  })());
});

async function fromCache(request) {
  return caches.match(request, { ignoreSearch: request.mode === 'navigate' });
}

async function page(event) {
  const url = new URL(event.request.url);
  const cache = await caches.open(APP);
  const network = fetch(event.request).then(async (res) => {
    if (res.ok && !res.redirected && KNOWN.has(url.pathname)) await cache.put(url.pathname, res.clone());
    return res;
  });
  event.waitUntil(network.catch(() => undefined));
  const cached = await cache.match(url.pathname);
  if (!cached) return network.catch(async () => (await cache.match(url.pathname.startsWith('/zh') ? '/zh' : '/')) ?? Response.error());
  const slow = new Promise((resolve) => setTimeout(() => resolve(cached), SLOW_MS));
  return Promise.race([network.catch(() => cached), slow]);
}

async function cacheFirst(request, name) {
  const hit = await caches.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok && res.type !== 'opaque') {
    const copy = res.clone();
    caches.open(name).then((c) => c.put(request, copy)).catch(() => undefined);
  }
  return res;
}

/** HEAD probe: the network when there is one, else "yes" if any cache holds the file. */
async function probe(request) {
  try {
    return await fetch(request);
  } catch (e) {
    const hit = await caches.match(request.url);
    if (!hit) throw e;
    return new Response(null, { status: 200, headers: hit.headers });
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method === 'HEAD') { event.respondWith(probe(request)); return; }
  if (request.method !== 'GET' || request.headers.has('range')) return;
  if (request.mode === 'navigate' && sameOrigin(url)) { event.respondWith(page(event)); return; }
  if (sameOrigin(url) && KNOWN.has(url.pathname)) { event.respondWith(cacheFirst(request, APP)); return; }
  if (isRuntime(url)) event.respondWith(cacheFirst(request, RUNTIME));
});
