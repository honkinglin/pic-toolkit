# AI models & network use

AI tools run **in the browser** (ONNX Runtime Web via `@huggingface/transformers`, inside a Web Worker). User images are never sent anywhere. What *is* downloaded, once, and then cached by the browser (Cache Storage):

| What | From | Size |
|---|---|---|
| Model weights | `huggingface.co`, fallback `hf-mirror.com` (tried in order, 20 s stall timeout) | see below |
| ONNX Runtime WASM | `cdn.jsdelivr.net` (transformers.js default) | ~14 MB (28 MB with WebGPU) |

## Background removal models
| UI name | Model | License | Size | Notes |
|---|---|---|---|---|
| Portrait | [`Xenova/modnet`](https://huggingface.co/Xenova/modnet) (MODNet) | Apache-2.0 | 26 MB (fp32, WASM) | Fast, great on people. The 7 MB q8 build was tried and leaves visible halos. Also used by the ID photo maker (cut-out and crown). |
| Any object | [`onnx-community/BiRefNet_lite-ONNX`](https://huggingface.co/onnx-community/BiRefNet_lite-ONNX) (BiRefNet-lite) | MIT | 115 MB (fp16, WebGPU) | Hidden without WebGPU. If it fails to run (e.g. GPU shader limits) the app falls back to Portrait automatically. |

### Licensing rule
Only **commercially usable** models are allowed (MIT / Apache-2.0), because the site may carry ads. Deliberately excluded:
- `briaai/RMBG-1.4` – non-commercial license
- `ISNet` / `@imgly/background-removal` – AGPL

A unit test (`matting` in `packages/core/test`) enforces the license allow-list.

## Face landmarks (ID photo maker)
| Model | License | Size | Hosting |
|---|---|---|---|
| MediaPipe Face Landmarker (`face_landmarker.task`, float16 v1) | Apache-2.0 | 3.7 MB | In the repo: `apps/web/public/models/face_landmarker-v1.task` (SHA-256 `64184e22…bc9ff`) |
| MediaPipe Tasks Vision WASM runtime | Apache-2.0 | 15 MB | Copied from `node_modules` at build time to `/mediapipe/<version>/wasm/` |

Both are served from the site itself because Google's model storage is unreachable in some regions. The face gives the chin, the eye line and the face width; the crown (top of the hair) still comes from the MODNet matte, searched only in the columns above the face. If the landmarker can't load or finds no face, the app falls back to framing from the silhouette and says so.

## Hosting the files yourself (recommended for production)
Both hosts can be unreachable in some regions. To self-host: upload the model repos to your own bucket/CDN with the same path layout (`/<repo>/resolve/main/...`), then pass your host first in `DEFAULT_MODEL_HOSTS` (`packages/core/src/matting-shared.ts`). Cloudflare Pages has a 25 MiB per-file limit, so serve the large `.onnx`/`.wasm` files from R2 or another CDN, not from the Pages bundle.
