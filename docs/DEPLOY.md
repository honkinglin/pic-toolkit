# Deploy

The site is fully static: `pnpm build` → `apps/web/dist`.

- **Cloudflare Pages** (recommended): build command `pnpm install && pnpm build`, output `apps/web/dist`, Node 20+ (set `NODE_VERSION=22`).
- **Vercel / Netlify**: same settings.
- **Environment variables** (build time):
  | Variable | Default | Used for |
  |---|---|---|
  | `SITE_URL` | `https://pic-toolkit.pages.dev` | canonical URLs, hreflang, Open Graph, `sitemap-index.xml`, `robots.txt` |
  | `PUBLIC_REPO_URL` | `https://github.com/honkinglin/pic-toolkit` | GitHub link in the header (set it in forks) |

  If the Cloudflare project name `pic-toolkit` is taken, Pages gives you another `*.pages.dev` name: set `SITE_URL` to it (or to your custom domain).
