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

// pdf.js needs fonts, CMaps (CJK text) and codec WASM at runtime. Serve them from the site itself,
// under a versioned path so they can be cached forever: /pdfjs/<version>/{cmaps,standard_fonts,wasm,iccs}/
const pdfjsDir = dirname(createRequire(new URL('../../packages/core/package.json', import.meta.url)).resolve('pdfjs-dist/package.json'));
const pdfjsVersion = JSON.parse(readFileSync(join(pdfjsDir, 'package.json'), 'utf8')).version;
const PDFJS_DIRS = ['cmaps', 'standard_fonts', 'wasm', 'iccs'];
const PDFJS_TYPES = { '.wasm': 'application/wasm', '.js': 'text/javascript', '.pfb': 'application/octet-stream', '.ttf': 'font/ttf', '.icc': 'application/vnd.iccprofile' };
const pdfjsAssets = {
  name: 'pdfjs-assets',
  hooks: {
    'astro:server:setup': ({ server }) => {
      server.middlewares.use(`/pdfjs/${pdfjsVersion}/`, (req, res, next) => {
        const rel = normalize(decodeURIComponent((req.url ?? '').split('?')[0])).replace(/^([/\\]|\.\.)+/, '');
        const file = join(pdfjsDir, rel);
        if (!PDFJS_DIRS.includes(rel.split(/[/\\]/)[0]) || !existsSync(file)) return next();
        res.setHeader('Content-Type', PDFJS_TYPES[extname(file)] ?? 'application/octet-stream');
        res.end(readFileSync(file));
      });
    },
    'astro:build:done': ({ dir }) => {
      for (const d of PDFJS_DIRS) cpSync(join(pdfjsDir, d), new URL(`pdfjs/${pdfjsVersion}/${d}/`, dir), { recursive: true });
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
  integrations: [react(), pdfjsAssets, sitemap({ i18n: { defaultLocale: 'en', locales: { en: 'en', zh: 'zh-CN' } } })],
  vite: {
    plugins: [dropOrtWasm],
    // WASM codecs resolve their .wasm via import.meta.url: keep them out of dep pre-bundling.
    optimizeDeps: { exclude: ['@huggingface/transformers', 'libheif-js', 'pdfjs-dist', '@jsquash/jpeg', '@jsquash/png', '@jsquash/webp', '@jsquash/avif', '@jsquash/oxipng', '@jsquash/resize'] },
    worker: { format: 'es' },
  },
  i18n: { defaultLocale: 'en', locales: ['en', 'zh'], routing: { prefixDefaultLocale: false } },
});
