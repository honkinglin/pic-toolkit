# Architecture

```
pic-toolkit/
├─ src/
│  ├─ core/          Image engine: codecs, workers, AI, PDF, presets. No UI; imported as `@core`
│  ├─ components/    React tool islands + Astro page parts
│  ├─ pages/         en at /, zh at /zh
│  └─ i18n/          en.json, zh.json
├─ test/             Unit tests for src/core (vitest)
├─ public/           Static files (incl. the face-landmark model)
├─ scripts/          check-core-boundary.mjs (CI)
└─ docs/
```

## Why these choices
| Decision | Reason |
|---|---|
| **Static site (Astro)** | Each tool is a crawlable HTML page → SEO, cheap hosting (Cloudflare Pages/Vercel free tier), fast LCP. React hydrates only the tool island. |
| **100% client-side** | Privacy is the main differentiator vs paid online converters; no bandwidth cost as traffic grows. |
| **One package, engine in `src/core`** | A single site doesn't need a monorepo. The engine stays UI-free (enforced in CI by `pnpm check:core`), so it is unit-tested on its own and could become a package again if a second consumer appears. |
| **Presets as data** (`icons.ts`) | Easy to add/review icon sizes; unit-testable. |
| **i18n via JSON dicts + path prefix** | `/` = English, `/zh/` = Chinese; `hreflang` + sitemap for SEO. Adding a locale = add a JSON + register in `i18n/index.ts` + a `pages/<locale>` folder. |

## Adding a tool
1. Put the logic in `src/core/<tool>.ts` with tests in `test/`.
2. Add strings to `en.json` and `zh.json` (`tools.<id>` + any `ui.*`).
3. Add the id to `TOOL_IDS` in `src/i18n/index.ts`.
4. Create `src/components/<Tool>.tsx` and map it in `ToolPage.astro`.
5. Run `pnpm og` and commit its link preview images (`public/og`; what they say is in `src/lib/og.ts`).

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
- Animated GIF/WebP input stays animated only when the output is WebP or GIF (converter, compressor, resizer, GIF tool); every other tool and format uses the first frame.
