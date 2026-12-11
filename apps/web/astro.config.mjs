import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import sitemap from '@astrojs/sitemap';
import { cpSync, existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, extname, join, normalize } from 'node:path';

// transformers.js loads ONNX Runtime's wasm from a CDN; the copy Vite would bundle (~26 MB) is never used
// and would exceed static-host per-file limits (Cloudflare Pages: 25 MiB).
const dropOrtWasm = {
  name: 'drop-unused-ort-wasm',
  generateBundle(_, bundle) {
    for (const key of Object.keys(bundle)) if (/ort-wasm-[^/]*\.wasm$/.test(key)) delete bundle[key];
  },
};

// Runtime files that libraries fetch themselves (not imported, so Vite doesn't bundle them). Served from
// the site under versioned paths so they can be cached forever and never come from a CDN:
//   /pdfjs/<version>/{cmaps,standard_fonts,wasm,iccs}/   pdf.js fonts, CMaps (CJK text), codec WASM
//   /mediapipe/<version>/wasm/                          MediaPipe Tasks Vision runtime (face landmarks)
const coreRequire = createRequire(new URL('../../packages/core/package.json', import.meta.url));
const pkgDir = (name, entry) => {
  // tasks-vision doesn't export package.json: walk up from its entry file instead.
  let d = dirname(coreRequire.resolve(entry));
  while (!existsSync(join(d, 'package.json')) || JSON.parse(readFileSync(join(d, 'package.json'), 'utf8')).name !== name) d = dirname(d);
  return d;
};
const vendor = (name, entry, prefix, dirs) => {
  const dir = pkgDir(name, entry);
  const version = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).version;
  return { dir, base: `/${prefix}/${version}/`, out: `${prefix}/${version}/`, dirs };
};
const VENDORED = [
  vendor('pdfjs-dist', 'pdfjs-dist/package.json', 'pdfjs', ['cmaps', 'standard_fonts', 'wasm', 'iccs']),
  vendor('@mediapipe/tasks-vision', '@mediapipe/tasks-vision', 'mediapipe', ['wasm']),
];
const TYPES = { '.wasm': 'application/wasm', '.js': 'text/javascript', '.pfb': 'application/octet-stream', '.ttf': 'font/ttf', '.icc': 'application/vnd.iccprofile' };
const vendorAssets = {
  name: 'vendor-assets',
  hooks: {
    'astro:server:setup': ({ server }) => {
      for (const v of VENDORED) {
        server.middlewares.use(v.base, (req, res, next) => {
          const rel = normalize(decodeURIComponent((req.url ?? '').split('?')[0])).replace(/^([/\\]|\.\.)+/, '');
          const file = join(v.dir, rel);
          if (!v.dirs.includes(rel.split(/[/\\]/)[0]) || !existsSync(file)) return next();
          res.setHeader('Content-Type', TYPES[extname(file)] ?? 'application/octet-stream');
          res.end(readFileSync(file));
        });
      }
    },
    'astro:build:done': ({ dir }) => {
      for (const v of VENDORED) for (const d of v.dirs) {
        // MediaPipe also ships a second, unused copy of its runtime ("module" build); skip it.
        cpSync(join(v.dir, d), new URL(`${v.out}${d}/`, dir), { recursive: true, filter: (src) => !/_module_internal\./.test(src) });
      }
    },
  },
};

export default defineConfig({
  // Public origin, used for canonical URLs, hreflang, Open Graph, sitemap and robots.txt.
  // SITE_URL wins; on Vercel the production domain is picked up automatically.
  site: process.env.SITE_URL
    || (process.env.VERCEL_PROJECT_PRODUCTION_URL && `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`)
    || 'https://pic-toolkit-self.vercel.app',
  // One URL per page: /pdf, never /pdf/ (Vercel redirects the slash form, see vercel.json).
  trailingSlash: 'never',
  integrations: [react(), vendorAssets, sitemap({ i18n: { defaultLocale: 'en', locales: { en: 'en', zh: 'zh-CN' } } })],
  vite: {
    plugins: [dropOrtWasm],
    // WASM codecs resolve their .wasm via import.meta.url: keep them out of dep pre-bundling.
    define: {
      // Where the MediaPipe runtime is served (versioned, see VENDORED above).
      'import.meta.env.PUBLIC_MEDIAPIPE_WASM': JSON.stringify(`${VENDORED[1].base}wasm`),
    },
    optimizeDeps: { exclude: ['@huggingface/transformers', 'libheif-js', 'pdfjs-dist', '@mediapipe/tasks-vision', '@jsquash/jpeg', '@jsquash/png', '@jsquash/webp', '@jsquash/avif', '@jsquash/oxipng', '@jsquash/resize'] },
    worker: { format: 'es' },
  },
  i18n: { defaultLocale: 'en', locales: ['en', 'zh'], routing: { prefixDefaultLocale: false } },
});
