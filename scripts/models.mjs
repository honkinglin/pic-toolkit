// AI model files the site serves itself, so the AI tools work where huggingface.co is unreachable.
// They are downloaded at build time (not committed: too big for git), pinned to a commit and checked by
// SHA-256. Layout matches the Hugging Face hub, so transformers.js can use the site as a model host:
//   /models/hf/<rev>/<repo>/resolve/main/<file>
// `pnpm fetch-models` fills .cache/hf for the dev server.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** Bump `rev` (a short tag in the URL) whenever a file changes: the files are cached as immutable. */
export const MODEL_REV = 'r2'; // r2: MODNet served whole again (r1 had it only in parts, which transformers.js can't read)
export const MODEL_FILES = [
  // MODNet (Apache-2.0), background removal and ID photos. Commit fa2fa546 of Xenova/modnet.
  { repo: 'Xenova/modnet', commit: 'fa2fa546052fba4c08921230a26cc69a333fca12', file: 'config.json', sha256: 'e144d8af9b1f09649785c77f592a76bbc69504ae02e43700663b2a9f00d9c8a2' },
  { repo: 'Xenova/modnet', commit: 'fa2fa546052fba4c08921230a26cc69a333fca12', file: 'preprocessor_config.json', sha256: '07d83634b1fdd20142ca6e3fe55ab92b558f56d1b0f005ff3a7926f1c9e1165d' },
  { repo: 'Xenova/modnet', commit: 'fa2fa546052fba4c08921230a26cc69a333fca12', file: 'onnx/model.onnx', sha256: '07c308cf0fc7e6e8b2065a12ed7fc07e1de8febb7dc7839d7b7f15dd66584df9' },
  // BiRefNet-lite fp16 (MIT), background removal "any object" (WebGPU). 109 MiB: served in parts, which
  // transformers.js reads through partsFetch (src/core/ai-hosts.ts).
  { repo: 'onnx-community/BiRefNet_lite-ONNX', commit: 'de15b22ba131738a16dff04aab8bdf8dc32e3ac1', file: 'config.json', sha256: '50acd2d700ee3d5facdcf3aab2312bb586372726dce8bdd5741bdae0ca6eb84f' },
  { repo: 'onnx-community/BiRefNet_lite-ONNX', commit: 'de15b22ba131738a16dff04aab8bdf8dc32e3ac1', file: 'preprocessor_config.json', sha256: '447d9ccb2c4129ab0ca045fc293e7d79dbc45e293ac1e94818d865db77f65a54' },
  { repo: 'onnx-community/BiRefNet_lite-ONNX', commit: 'de15b22ba131738a16dff04aab8bdf8dc32e3ac1', file: 'onnx/model_fp16.onnx', sha256: 'd39b897ceb16ae654c1731f3dba0cf9b368d9cae74b5a57459b455cc8bfec402', parts: true },
  // PP-OCRv4 mobile detection + recognition (Apache-2.0, PaddleOCR; ONNX conversion by RapidOCR).
  { repo: 'SWHL/RapidOCR', commit: '1cfba2e90fc938db55889873735088de210cc173', file: 'PP-OCRv4/ch_PP-OCRv4_det_infer.onnx', sha256: 'd2a7720d45a54257208b1e13e36a8479894cb74155a5efe29462512d42f49da9' },
  { repo: 'SWHL/RapidOCR', commit: '1cfba2e90fc938db55889873735088de210cc173', file: 'PP-OCRv4/ch_PP-OCRv4_rec_infer.onnx', sha256: '48fc40f24f6d2a207a2b1091d3437eb3cc3eb6b676dc3ef9c37384005483683b' },
  // MI-GAN 512 Places2, "pipeline v2" export (MIT, Picsart AI Research), object eraser. 26.8 MiB: served in parts.
  { repo: 'andraniksargsyan/migan', commit: '1538c135034b8cfe7a8472f34d09c8a5a45b17a7', file: 'migan_pipeline_v2.onnx', sha256: '6f1f3530a1a2324b19752018ce756088b07973cda8d7d890034ace5c8a48c40b', parts: true },
  // Swin2SR (Apache-2.0, Conde et al.; ONNX by Xenova), AI upscaling. Lightweight ×2 (fidelity) and
  // real-world ×4 (BSRGAN degradations, PSNR-trained). The ×4 file is 50.3 MiB: served in parts.
  { repo: 'Xenova/swin2SR-lightweight-x2-64', commit: '92a21aca5713f20faf9a87590cdfbdce2e34112c', file: 'onnx/model.onnx', sha256: 'c2abbfe0cc8e685b5e11964970f8ebe3d24072e904fd5545a30ac31ec1e110db' },
  { repo: 'Xenova/swin2SR-realworld-sr-x4-64-bsrgan-psnr', commit: 'd0e9926970c93e472ce2392373d72597fc849027', file: 'onnx/model.onnx', sha256: 'f496dc73dcc01d778b1a12eb4c4038d6b27cd1c0b5bcd4258455ed6d7816c835', parts: true },
];

/** Static hosts cap file size (Cloudflare Pages: 25 MiB). */
export const HOST_FILE_LIMIT = 25 * 1024 * 1024;
/**
 * Files marked `parts: true` are published as parts `<file>.0`, `<file>.1`, … of this size, which the
 * browser joins (fetchModelFile, or partsFetch for transformers.js, in src/core/ai-hosts.ts). Files not
 * marked are served whole and must fit the limit.
 */
export const MODEL_PART = 16 * 1024 * 1024;

export const CACHE_DIR = new URL('../.cache/hf/', import.meta.url).pathname;
const sha = (b) => createHash('sha256').update(b).digest('hex');
const rel = (m) => join(m.repo, 'resolve', 'main', m.file);

/**
 * Make sure every file is in `dir` (verified), downloading what is missing. Returns false instead of
 * throwing when a download fails: the site then just falls back to the public hosts.
 */
export async function fetchModels(dir = CACHE_DIR, log = console) {
  let ok = true;
  for (const m of MODEL_FILES) {
    const dest = join(dir, rel(m));
    if (existsSync(dest) && sha(readFileSync(dest)) === m.sha256) continue;
    const url = `https://huggingface.co/${m.repo}/resolve/${m.commit}/${m.file}`;
    try {
      let res = await fetch(url, { signal: AbortSignal.timeout(120_000) });
      // The commit is gone when an author rewrites the history (MI-GAN, 2026-12). The latest file will do: the checksum decides.
      if (res.status === 404) res = await fetch(url.replace(m.commit, 'main'), { signal: AbortSignal.timeout(120_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (sha(buf) !== m.sha256) throw new Error('checksum mismatch');
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, buf);
      log.info?.(`model: ${m.repo}/${m.file} (${(buf.length / 1e6).toFixed(1)} MB)`);
    } catch (e) {
      ok = false;
      log.warn?.(`model: could not fetch ${url}: ${e.message}. The site will load it from huggingface.co instead.`);
    }
  }
  return ok;
}

/** Copy the verified cache into the build output under /models/hf/<rev>/. */
export function modelsOutDir(distDir) {
  return join(distDir, 'models', 'hf', MODEL_REV);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const ok = await fetchModels();
  process.exit(ok ? 0 : 1);
}
