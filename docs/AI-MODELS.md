# AI models & network use

AI tools run **in the browser** (ONNX Runtime Web via `@huggingface/transformers`, inside a Web Worker). User images are never sent anywhere. What *is* downloaded, once, and then cached by the browser (Cache Storage):

| What | From | Size |
|---|---|---|
| Model weights | `huggingface.co`, then the site itself (`/models/hf/<rev>/`, every model) | see below |
| ONNX Runtime WASM | `cdn.jsdelivr.net` (transformers.js default), else the site itself (`/ort/<version>/`) | ~26 MB |

Each host is probed first (5 s), so a blocked one costs seconds, not the 20 s download-stall timeout. If every host fails, the error lists why for each.

### Self-hosted copies
- **Model files** are not in git. `scripts/models.mjs` lists them (repo, pinned commit, SHA-256); the build downloads and verifies them into `.cache/hf` and copies them to `dist/models/hf/<rev>/<repo>/resolve/main/...` (the Hugging Face layout, so the site works as a transformers.js model host). A failed download only warns: the site then relies on the public hosts. Run `pnpm fetch-models` to serve them from the dev server too. Bump `MODEL_REV` when a file changes (they are cached as immutable).
- **ONNX Runtime**: only the build transformers.js loads (`ort-wasm-simd-threaded.asyncify`, from `onnxruntime-web`, the exact version transformers.js depends on). Its `.wasm` is over the 25 MiB per-file limit of some static hosts, so the build writes it in 16 MiB parts; the worker joins them and passes the result as `wasmBinary`. Safari < 26 without WebGPU loads a different build and keeps using the CDN.

## Background removal models
| UI name | Model | License | Size | Notes |
|---|---|---|---|---|
| Portrait | [`Xenova/modnet`](https://huggingface.co/Xenova/modnet) (MODNet) | Apache-2.0 | 26 MB (fp32, WASM) | Fast, great on people. The 7 MB q8 build was tried and leaves visible halos. Also used by the ID photo maker (cut-out and crown). |
| Any object | [`onnx-community/BiRefNet_lite-ONNX`](https://huggingface.co/onnx-community/BiRefNet_lite-ONNX) (BiRefNet-lite) | MIT | 115 MB (fp16, WebGPU) | Hidden without WebGPU. If it fails to run (e.g. GPU shader limits) the app falls back to Portrait automatically. |

### Licensing rule
Only **commercially usable** models are allowed (MIT / Apache-2.0), because the site may carry ads. Deliberately excluded:
- `briaai/RMBG-1.4` – non-commercial license
- `ISNet` / `@imgly/background-removal` – AGPL

A unit test (`matting` in `test/core.test.ts`) enforces the license allow-list.

## Text recognition (OCR)
| Model | License | Size | Notes |
|---|---|---|---|
| PaddleOCR PP-OCRv4 mobile detection, [`SWHL/RapidOCR`](https://huggingface.co/SWHL/RapidOCR) `PP-OCRv4/ch_PP-OCRv4_det_infer.onnx` | Apache-2.0 | 4.7 MB | Text regions (DB). |
| PaddleOCR PP-OCRv4 mobile recognition, same repo, `ch_PP-OCRv4_rec_infer.onnx` | Apache-2.0 | 10.9 MB | Chinese + English + digits, 6623 characters; the character list is read from the model's metadata. |

Run with ONNX Runtime Web directly (`src/core/ocr.worker.ts`, WASM), not through transformers.js. Downloaded through `fetchModelFile` (`src/core/ai-hosts.ts`): same host order as the other models, kept in Cache Storage (`pic-toolkit-models`) keyed by path, so a later host change doesn't download again. Both files are self-hosted (`scripts/models.mjs`). The angle classifier (upside-down text) is not used yet.

`onnxruntime-web` is a direct dependency pinned to the exact version `@huggingface/transformers` uses; the build fails if they differ, because the self-hosted runtime copy has to match both.

## Object eraser
| Model | License | Size | Notes |
|---|---|---|---|
| MI-GAN 512 Places2 (Picsart AI Research), [`andraniksargsyan/migan`](https://huggingface.co/andraniksargsyan/migan) `migan_pipeline_v2.onnx` | MIT | 28 MB | uint8 RGB `image` [1,3,H,W] + uint8 `mask` [1,1,H,W] (0 = fill, 255 = keep) → `result`, same size. Crops around the hole and resizes to 512 inside the graph. |

Run with ONNX Runtime Web (`src/core/inpaint.worker.ts`, WASM), downloaded through `fetchModelFile` like the OCR models. At 26.8 MiB the file is over static-host limits, so the site serves it as `migan_pipeline_v2.onnx.0` and `.1` (16 MiB parts, `MODEL_PART` in `scripts/models.mjs`); `fetchModelFile` falls back to the parts on a host that has no whole file. Only files marked `parts: true` in `scripts/models.mjs` are split: transformers.js (MODNet) fetches whole files, so the build refuses any unsplit file over 25 MiB. LaMa (Apache-2.0, ~200 MB) would fill large areas better but is too big to download in a browser tool.

## Upscaling (AI upscaler)
| Model | License | Size | Notes |
|---|---|---|---|
| Swin2SR lightweight ×2, [`Xenova/swin2SR-lightweight-x2-64`](https://huggingface.co/Xenova/swin2SR-lightweight-x2-64) `onnx/model.onnx` | Apache-2.0 | 8 MB | "Faithful" ×2. float32 `pixel_values` [1,3,H,W] in 0–1 (H, W multiples of 8) → `reconstruction` [1,3,2H,2W]. |
| Swin2SR real-world ×4 (BSRGAN degradations, PSNR), [`Xenova/swin2SR-realworld-sr-x4-64-bsrgan-psnr`](https://huggingface.co/Xenova/swin2SR-realworld-sr-x4-64-bsrgan-psnr) `onnx/model.onnx` | Apache-2.0 | 53 MB | "Enhance" ×4, same interface. Served in four 16 MiB parts. |

Weights by Conde et al. ([mv-lab/swin2sr](https://github.com/mv-lab/swin2sr), originals at `caidas/swin2SR-*`, Apache-2.0); ONNX exports by Xenova. Run with ONNX Runtime Web in a worker (`src/core/upscale.worker.ts`): WebGPU when an adapter exists, else WASM. The image is processed in tiles (192 px on WebGPU, 96 px on WASM) each read with a 16 px margin of neighbouring pixels and padded to a multiple of 8; only each tile's middle is kept, so there are no seams. Alpha is resized normally. Outputs are capped at 16.7 MP / 16384 px a side (bigger inputs are reduced first).

Measured (Apple GPU, Chrome, 512×512 input): ×2 ≈ 4 s on WebGPU, ≈ 27 s on single-thread WASM; ×4 ≈ 13 s on WebGPU, ≈ 190 s on WASM. Without WebGPU only ×2 is offered. The fp16 exports fail on WebGPU in ONNX Runtime 1.31-dev, and the int8 ones are no faster on WASM, so the fp32 files are used. Real-ESRGAN (BSD-3-Clause) was not considered: the project only uses MIT / Apache-2.0 models.

## Face landmarks (ID photo maker, blur & redact)
| Model | License | Size | Hosting |
|---|---|---|---|
| MediaPipe Face Landmarker (`face_landmarker.task`, float16 v1) | Apache-2.0 | 3.7 MB | In the repo: `public/models/face_landmarker-v1.task` (SHA-256 `64184e22…bc9ff`) |
| MediaPipe Tasks Vision WASM runtime | Apache-2.0 | 15 MB | Copied from `node_modules` at build time to `/mediapipe/<version>/wasm/` |

Both are served from the site itself because Google's model storage is unreachable in some regions. The face gives the chin, the eye line and the face width; the crown (top of the hair) still comes from the MODNet matte, searched only in the columns above the face. If the landmarker can't load or finds no face, the app falls back to framing from the silhouette and says so.

## BiRefNet-lite on the site
BiRefNet-lite's weights are one 115 MB file, over static-host file limits, so the site serves them as 7 parts of 16 MiB like the other big models. transformers.js fetches whole files, so the background-removal worker gives it `partsFetch` (`src/core/ai-hosts.ts`) as `env.fetch`: when the site has no whole file but has `<file>.0`, the parts are streamed back as one response (with the summed size, so progress is right).

`hf-mirror.com` is no longer tried: outside mainland China it answers every file with a redirect to huggingface.co that has no CORS header, so a web page can never read it, and every model is on the site anyway.
