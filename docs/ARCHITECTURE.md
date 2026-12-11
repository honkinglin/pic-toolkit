# Architecture

```
pic-toolkit/
├─ apps/
│  ├─ web/            Astro (static output) + React islands, i18n en/zh
│  └─ extension/      MV3 extension, reuses core's codecs and the web's components
├─ packages/
│  └─ core/           Framework-agnostic image engine (TypeScript)
└─ docs/
```

## Why these choices
| Decision | Reason |
|---|---|
| **Static site (Astro)** | Each tool is a crawlable HTML page → SEO, cheap hosting (Cloudflare Pages/Vercel free tier), fast LCP. React hydrates only the tool island. |
| **100% client-side** | Privacy is the main differentiator vs paid online converters; no bandwidth cost as traffic grows. |
| **`core` package with no UI** | Same engine for web, extension, CLI and tests. |
| **Presets as data** (`icons.ts`) | Easy to add/review icon sizes; unit-testable. |
| **i18n via JSON dicts + path prefix** | `/` = English, `/zh/` = Chinese; `hreflang` + sitemap for SEO. Adding a locale = add a JSON + register in `i18n/index.ts` + a `pages/<locale>` folder. |

## Adding a tool
1. Put the logic in `packages/core/src/<tool>.ts` with tests.
2. Add strings to `en.json` and `zh.json` (`tools.<id>` + any `ui.*`).
3. Add the id to `TOOL_IDS` in `apps/web/src/i18n/index.ts`.
4. Create `apps/web/src/components/<Tool>.tsx` and map it in `ToolPage.astro`.

## Processing pipeline
```
main thread                          worker (core/src/worker.ts)
File ─ prepareSource (SVG→PNG) ─►  createImageBitmap → ImageData
                                     └ resize (lanczos3, WASM)
                                     └ flatten alpha (JPEG)
                                     └ MozJPEG | WebP | AVIF | PNG+OxiPNG (WASM)
Blob ◄──────────── transferable ArrayBuffer
```
- `codec.ts` – pure pipeline (no worker globals); `worker.ts` – message shim; `pool.ts` – `WorkerPool` (≤4 workers); `convert.ts` – high-level `convertFile`.
- WASM files are emitted by Vite next to the bundle and fetched on first use; `optimizeDeps.exclude` in `astro.config.mjs` keeps them resolvable in dev.
- Progress: workers post a `start` message when a job begins (UI shows queued → processing), and `WorkerPool.warmup(format)` loads a codec's WASM ahead of time, exposing `engineState()` / `subscribe()` (used by `useEngine`).
- ICO = PNG-in-ICO ladder (16…256) built by `ico.ts`.

## Known limitations
- AVIF/HEIC *input* depends on browser `createImageBitmap` support (HEIC needs libheif-wasm, planned).
- AVIF encoder is slow on big images (speed=8 is used to compromise).
- Animated GIF/WebP input only keeps the first frame.
