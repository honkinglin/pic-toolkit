import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import sitemap from '@astrojs/sitemap';

// transformers.js loads ONNX Runtime's wasm from a CDN; the copy Vite would bundle (~26 MB) is never used
// and would exceed static-host per-file limits (Cloudflare Pages: 25 MiB).
const dropOrtWasm = {
  name: 'drop-unused-ort-wasm',
  generateBundle(_, bundle) {
    for (const key of Object.keys(bundle)) if (/ort-wasm-[^/]*\.wasm$/.test(key)) delete bundle[key];
  },
};

export default defineConfig({
  // Public origin, used for canonical URLs, hreflang, Open Graph, sitemap and robots.txt. Set SITE_URL when deploying to your own domain.
  site: process.env.SITE_URL || 'https://pic-toolkit.pages.dev',
  integrations: [react(), sitemap({ i18n: { defaultLocale: 'en', locales: { en: 'en', zh: 'zh-CN' } } })],
  vite: {
    plugins: [dropOrtWasm],
    // WASM codecs resolve their .wasm via import.meta.url: keep them out of dep pre-bundling.
    optimizeDeps: { exclude: ['@huggingface/transformers', '@jsquash/jpeg', '@jsquash/png', '@jsquash/webp', '@jsquash/avif', '@jsquash/oxipng', '@jsquash/resize'] },
    worker: { format: 'es' },
  },
  i18n: { defaultLocale: 'en', locales: ['en', 'zh'], routing: { prefixDefaultLocale: false } },
});
