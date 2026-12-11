# Deploy

The site is fully static: `pnpm build` → `dist/`.

## Vercel (default)

Nothing needs to be set in the dashboard: Root Directory is the repo root and `vercel.json` sets the build, output, cache and security headers.

1. Import the GitHub repo at <https://vercel.com/new> (Vercel detects Astro).
2. Deploy. Every push to `main` deploys to production; every pull request gets a preview URL.

Or from the terminal: `npx vercel login`, then `npx vercel --prod` in the repo root.

The production domain (`VERCEL_PROJECT_PRODUCTION_URL`) is used automatically for canonical URLs, hreflang, Open Graph, `sitemap-index.xml` and `robots.txt`. Set `SITE_URL` only to override it.

## Environment variables (build time, all optional)

| Variable | Default | Used for |
|---|---|---|
| `SITE_URL` | Vercel production domain, else `https://pic-toolkit-self.vercel.app` | canonical URLs, hreflang, Open Graph, sitemap, robots.txt |
| `PUBLIC_REPO_URL` | `https://github.com/honkinglin/pic-toolkit` | GitHub link in the header (set it in forks) |

## Other static hosts

Cloudflare Pages, Netlify and others work with the same settings: install `pnpm install --frozen-lockfile`, build `pnpm build`, output `dist`, Node 20+, and set `SITE_URL`. Cloudflare Pages limits files to 25 MiB; CI checks the build stays under that.

