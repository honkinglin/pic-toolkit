# Deploy

The site is fully static: `pnpm build` → `dist/`.

## Vercel (default)

Nothing needs to be set in the dashboard: Root Directory is the repo root and `vercel.json` sets the build, output, cache and security headers.

1. Import the GitHub repo at <https://vercel.com/new> (Vercel detects Astro).
2. Deploy. Every push to `main` deploys to production; every pull request gets a preview URL.

Or from the terminal: `npx vercel login`, then `npx vercel --prod` in the repo root.

The production domain (`VERCEL_PROJECT_PRODUCTION_URL`) is used automatically for canonical URLs, hreflang, Open Graph, `sitemap-index.xml` and `robots.txt`. Set `SITE_URL` only to override it.

## Cross-origin isolation

Every page is sent with `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` (`vercel.json`). That makes the page `crossOriginIsolated`, which unlocks `SharedArrayBuffer` and so multithreaded ONNX Runtime (AI tools on CPU) and AVIF encoding: about 2–2.5× faster without a GPU (upscale ×2, 256²: 12.5 s → 4.9 s; background removal 1.9 s → 0.9 s; AVIF 1600×1200 0.9 s → 0.4 s; Chrome, 11 cores).

The cost: anything loaded from another host must allow it (CORS or `Cross-Origin-Resource-Policy: cross-origin`). jsDelivr and Hugging Face do. A future analytics script, embedded video or hotlinked image that doesn't will fail to load: pick one that does, or switch to `COEP: credentialless` (not supported by Safari). Another host serving the site needs the same two headers, or the tools still work, just single-threaded. The browser tests run with the same headers (`COEP=require-corp node e2e/serve.mjs`) and check they match `vercel.json`.

## Environment variables (build time, all optional)

| Variable | Default | Used for |
|---|---|---|
| `SITE_URL` | Vercel production domain, else `https://pic-toolkit-self.vercel.app` | canonical URLs, hreflang, Open Graph, sitemap, robots.txt |
| `PUBLIC_REPO_URL` | `https://github.com/honkinglin/pic-toolkit` | GitHub link in the header (set it in forks) |

## Other static hosts

Cloudflare Pages, Netlify and others work with the same settings: install `pnpm install --frozen-lockfile`, build `pnpm build`, output `dist`, Node 20+, and set `SITE_URL`. Cloudflare Pages limits files to 25 MiB; CI checks the build stays under that.

