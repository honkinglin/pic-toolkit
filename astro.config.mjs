import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import sitemap from '@astrojs/sitemap';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, extname, join, normalize } from 'node:path';
import { CACHE_DIR, HOST_FILE_LIMIT, MODEL_FILES, MODEL_PART, MODEL_REV, fetchModels } from './scripts/models.mjs';

// transformers.js loads ONNX Runtime's wasm itself (from jsDelivr, or from /ort/ below); the copy Vite
// would bundle is never used.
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
//   /ort/<version>/                                     ONNX Runtime Web (AI tools), used when jsDelivr is unreachable
const req = createRequire(import.meta.url);
const pkgDir = (name, entry, from = req) => {
  // tasks-vision doesn't export package.json: walk up from its entry file instead.
  let d = dirname(from.resolve(entry));
  while (!existsSync(join(d, 'package.json')) || JSON.parse(readFileSync(join(d, 'package.json'), 'utf8')).name !== name) d = dirname(d);
  return d;
};
const vendor = (name, entry, prefix, dirs) => {
  const dir = pkgDir(name, entry);
  const version = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).version;
  return { dir, base: `/${prefix}/${version}/`, out: `${prefix}/${version}/`, dirs };
};
// onnxruntime-web is transformers.js's dependency (exact version), so resolve it from there.
const fromTransformers = createRequire(join(pkgDir('@huggingface/transformers', '@huggingface/transformers'), 'package.json'));
const VENDORED = [
  vendor('pdfjs-dist', 'pdfjs-dist/package.json', 'pdfjs', ['cmaps', 'standard_fonts', 'wasm', 'iccs']),
  vendor('@mediapipe/tasks-vision', '@mediapipe/tasks-vision', 'mediapipe', ['wasm']),
];
// ONNX Runtime: only the build onnxruntime-web/webgpu loads ("asyncify", for both WASM and WebGPU). Its
// .wasm (~26 MB) is over static-host per-file limits, so it is served in parts and joined by the worker.
const ORT_DIR = join(pkgDir('onnxruntime-web', 'onnxruntime-web', fromTransformers), 'dist');
const ORT_VERSION = JSON.parse(readFileSync(join(ORT_DIR, '..', 'package.json'), 'utf8')).version;
// The OCR worker imports onnxruntime-web directly: it must be the same build as the copy served here.
const ortDirect = JSON.parse(readFileSync(join(pkgDir('onnxruntime-web', 'onnxruntime-web'), 'package.json'), 'utf8')).version;
if (ortDirect !== ORT_VERSION) throw new Error(`onnxruntime-web ${ortDirect} (package.json) must match ${ORT_VERSION} (@huggingface/transformers): pin the same version`);
// transformers.js imports onnxruntime-common without declaring it, so which copy it got depended on how the
// packages were installed. package.json declares it (pnpm.packageExtensions): keep it on onnxruntime-web's version.
const common = (from) => JSON.parse(readFileSync(join(pkgDir('onnxruntime-common', 'onnxruntime-common', from), 'package.json'), 'utf8')).version;
const [commonAi, commonWeb] = [common(fromTransformers), common(createRequire(join(ORT_DIR, '..', 'package.json')))];
if (commonAi !== commonWeb) throw new Error(`onnxruntime-common ${commonAi} (@huggingface/transformers) must match ${commonWeb} (onnxruntime-web): set that version in package.json, pnpm.packageExtensions`);
const ORT_BASE = `/ort/${ORT_VERSION}/`;
const ORT_MJS = 'ort-wasm-simd-threaded.asyncify.mjs';
const ORT_WASM = 'ort-wasm-simd-threaded.asyncify.wasm';
const ORT_PART = 16 * 1024 * 1024;
const ORT_PARTS = Math.ceil(statSync(join(ORT_DIR, ORT_WASM)).size / ORT_PART);
const ortFiles = () => {
  const wasm = readFileSync(join(ORT_DIR, ORT_WASM));
  const files = { [ORT_MJS]: readFileSync(join(ORT_DIR, ORT_MJS)) };
  for (let i = 0; i < ORT_PARTS; i++) files[`${ORT_WASM}.${i}`] = wasm.subarray(i * ORT_PART, (i + 1) * ORT_PART);
  return files;
};
const MODELS_BASE = `/models/hf/${MODEL_REV}/`;
const TYPES = { '.wasm': 'application/wasm', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.pfb': 'application/octet-stream', '.ttf': 'font/ttf', '.icc': 'application/vnd.iccprofile' };
const vendorAssets = {
  name: 'vendor-assets',
  hooks: {
    'astro:server:setup': ({ server }) => {
      let ort;
      server.middlewares.use(ORT_BASE, (req, res, next) => {
        const body = (ort ??= ortFiles())[(req.url ?? '').split('?')[0].slice(1)];
        if (!body) return next();
        res.setHeader('Content-Type', req.url.includes('.mjs') ? 'text/javascript' : 'application/octet-stream');
        res.end(body);
      });
      server.middlewares.use(MODELS_BASE, (req, res, next) => {
        const rel = normalize(decodeURIComponent((req.url ?? '').split('?')[0])).replace(/^([/\\]|\.\.)+/, '');
        const file = join(CACHE_DIR, rel);
        if (!existsSync(file)) return next(); // run `pnpm fetch-models` to serve them in dev
        res.setHeader('Content-Type', TYPES[extname(file)] ?? 'application/octet-stream');
        res.end(readFileSync(file));
      });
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
    'astro:build:done': async ({ dir, logger }) => {
      for (const v of VENDORED) for (const d of v.dirs) {
        // MediaPipe also ships a second, unused copy of its runtime ("module" build); skip it.
        const filter = (src) => !/_module_internal\./.test(src);
        cpSync(join(v.dir, d), new URL(`${v.out}${d}/`, dir), { recursive: true, filter });
      }
      mkdirSync(new URL(ORT_BASE.slice(1), dir), { recursive: true });
      for (const [name, body] of Object.entries(ortFiles())) writeFileSync(new URL(`${ORT_BASE.slice(1)}${name}`, dir), body);
      // Model files: downloaded (verified) into .cache, then copied. A failed download only warns.
      await fetchModels(CACHE_DIR, logger);
      for (const m of MODEL_FILES) {
        const src = join(CACHE_DIR, m.repo, 'resolve', 'main', m.file);
        if (!existsSync(src)) continue;
        const dest = new URL(`${MODELS_BASE.slice(1)}${m.repo}/resolve/main/${m.file}`, dir);
        if (!m.parts) {
          if (statSync(src).size > HOST_FILE_LIMIT) throw new Error(`${m.repo}/${m.file} is over the host's 25 MiB limit: mark it \`parts: true\` in scripts/models.mjs`);
          cpSync(src, dest);
          continue;
        }
        const body = readFileSync(src);
        mkdirSync(new URL('.', dest), { recursive: true });
        for (let i = 0; i * MODEL_PART < body.length; i++) writeFileSync(`${dest.pathname}.${i}`, body.subarray(i * MODEL_PART, (i + 1) * MODEL_PART));
      }
    },
  },
};

// Service worker (scripts/sw.js), with this build's files listed: pages, app shell and codecs are
// cached on the first visit, so every tool works offline.
const serviceWorker = {
  name: 'service-worker',
  hooks: {
    'astro:build:done': ({ dir, logger }) => {
      const root = dir.pathname;
      const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
      const files = walk(root).map((f) => '/' + f.slice(root.length).split('\\').join('/'));
      const pages = files.filter((f) => f.endsWith('/index.html')).map((f) => f.slice(0, -'/index.html'.length) || '/').sort();
      const astro = files.filter((f) => f.startsWith('/_astro/'));
      const shell = [
        ...astro.filter((f) => /\.(js|css|woff2)$/.test(f)),
        ...files.filter((f) => f.startsWith('/icons/') || f.endsWith('manifest.webmanifest')),
        '/favicon.svg',
      ].sort();
      const wasm = astro.filter((f) => f.endsWith('.wasm')).sort();
      const hash = createHash('sha256');
      for (const f of [...files].sort()) if (f.endsWith('.html') || f.startsWith('/_astro/') || f.endsWith('.webmanifest')) hash.update(f).update(f.endsWith('.html') || f.endsWith('.webmanifest') ? readFileSync(join(root, f)) : '');
      const head = `const VERSION = ${JSON.stringify(hash.digest('hex').slice(0, 12))};\nconst PAGES = ${JSON.stringify(pages)};\nconst SHELL = ${JSON.stringify(shell)};\nconst WASM = ${JSON.stringify(wasm)};\n`;
      writeFileSync(join(root, 'sw.js'), head + readFileSync(new URL('./scripts/sw.js', import.meta.url), 'utf8'));
      logger.info(`sw.js: ${pages.length} pages, ${shell.length} shell files, ${wasm.length} codecs`);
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
  integrations: [react(), vendorAssets, serviceWorker, sitemap({ i18n: { defaultLocale: 'en', locales: { en: 'en', zh: 'zh-CN' } } })],
  vite: {
    plugins: [dropOrtWasm],
    // WASM codecs resolve their .wasm via import.meta.url: keep them out of dep pre-bundling.
    define: {
      // Where the MediaPipe runtime is served (versioned, see VENDORED above).
      'import.meta.env.PUBLIC_MEDIAPIPE_WASM': JSON.stringify(`${VENDORED[1].base}wasm`),
      // Self-hosted fallbacks for the AI tools: ONNX Runtime and the Hugging Face model files.
      'import.meta.env.PUBLIC_ORT_BASE': JSON.stringify(ORT_BASE),
      'import.meta.env.PUBLIC_ORT_PARTS': JSON.stringify(ORT_PARTS),
      'import.meta.env.PUBLIC_MODEL_HOST': JSON.stringify(MODELS_BASE),
    },
    // gifenc's package.json points Node at a CommonJS build whose named exports Node can't see; bundle its ESM build for SSR.
    ssr: { noExternal: ['gifenc'] },
    optimizeDeps: { exclude: ['@huggingface/transformers', 'onnxruntime-web', 'libheif-js', 'pdfjs-dist', '@mediapipe/tasks-vision', '@jsquash/jpeg', '@jsquash/png', '@jsquash/webp', '@jsquash/avif', '@jsquash/oxipng', '@jsquash/resize', 'svgtidy'] },
    worker: { format: 'es' },
  },
  i18n: { defaultLocale: 'en', locales: ['en', 'zh'], routing: { prefixDefaultLocale: false } },
});
