# Third-party components

PicToolkit is MIT-licensed. It bundles these libraries under their own licenses:

| Component | License | Used for |
|---|---|---|
| [jSquash](https://github.com/jamsinclair/jSquash) (MozJPEG, libwebp, libavif, OxiPNG, resize) | Apache-2.0 and the codecs' own BSD-style licenses | encoding and resizing |
| [libheif](https://github.com/strukturag/libheif) + libde265 via [libheif-js](https://github.com/catdad-experiments/libheif-js) | **LGPL-3.0** | decoding HEIC/HEIF photos |
| [PDF.js](https://github.com/mozilla/pdf.js) (`pdfjs-dist`) with its CMaps, standard fonts and JBIG2/OpenJPEG/QCMS WASM | Apache-2.0 (bundled codecs: BSD/MIT-style, see `node_modules/pdfjs-dist/wasm/LICENSE_*`) | PDF to images |
| [MediaPipe Tasks Vision](https://github.com/google-ai-edge/mediapipe) (`@mediapipe/tasks-vision`) and the [Face Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker) model (`public/models/face_landmarker-v1.task`, float16 v1) | Apache-2.0 | ID photo: chin, eyes and face width; blur & redact: finding faces |
| [pdf-lib](https://github.com/Hopding/pdf-lib) | MIT | images to PDF |
| [SVGO](https://github.com/svg/svgo) (`svgo/browser`, bundling csso, css-tree, css-select/css-what/domutils, sax) | MIT (bundled: MIT, BSD-2-Clause, ISC, BlueOak-1.0.0, CC0) | SVG optimizer (loaded only on that page, in a worker) |
| [imagetracerjs](https://github.com/jankovicsandras/imagetracerjs) | Unlicense | PNG to SVG |
| [fflate](https://github.com/101arrowz/fflate) | MIT | ZIP downloads |
| [gifenc](https://github.com/mattdesl/gifenc) | MIT | GIF encoding |
| [gifuct-js](https://github.com/matt-way/gifuct-js) | MIT | GIF decoding |
| [Transformers.js](https://github.com/huggingface/transformers.js) + ONNX Runtime Web | Apache-2.0 / MIT | AI background removal (models: see [AI-MODELS.md](AI-MODELS.md)) |
| [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) | MIT | OCR, object eraser and AI upscaler (runs those models directly) |
| [MI-GAN](https://github.com/Picsart-AI-Research/MI-GAN) model (Picsart AI Research), ONNX export [`andraniksargsyan/migan`](https://huggingface.co/andraniksargsyan/migan) | MIT | object eraser (downloaded at runtime, see [AI-MODELS.md](AI-MODELS.md)) |
| [Swin2SR](https://github.com/mv-lab/swin2sr) models (Conde et al.), ONNX exports by [Xenova](https://huggingface.co/Xenova/swin2SR-lightweight-x2-64) | Apache-2.0 | AI upscaler (downloaded at runtime, see [AI-MODELS.md](AI-MODELS.md)) |
| [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) PP-OCRv4 models, ONNX conversion by [RapidOCR](https://github.com/RapidAI/RapidOCR) | Apache-2.0 | OCR (downloaded at runtime, see [AI-MODELS.md](AI-MODELS.md)) |

## LGPL-3.0 (libheif)

libheif-js is used **unmodified** and is loaded as its own file (`libheif-bundle-*.js`, inside a dedicated worker) only when a HEIC file is opened; it is not compiled into PicToolkit's own code. You can replace it with your own build of libheif-js by swapping that dependency and rebuilding. Source code: <https://github.com/strukturag/libheif> and <https://github.com/catdad-experiments/libheif-js>. Full license text: `node_modules/libheif-js/LICENSE`.
