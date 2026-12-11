# Third-party components

PicToolkit is MIT-licensed. It bundles these libraries under their own licenses:

| Component | License | Used for |
|---|---|---|
| [jSquash](https://github.com/jamsinclair/jSquash) (MozJPEG, libwebp, libavif, OxiPNG, resize) | Apache-2.0 and the codecs' own BSD-style licenses | encoding and resizing |
| [libheif](https://github.com/strukturag/libheif) + libde265 via [libheif-js](https://github.com/catdad-experiments/libheif-js) | **LGPL-3.0** | decoding HEIC/HEIF photos |
| [pdf-lib](https://github.com/Hopding/pdf-lib) | MIT | images to PDF |
| [imagetracerjs](https://github.com/jankovicsandras/imagetracerjs) | Unlicense | PNG to SVG |
| [fflate](https://github.com/101arrowz/fflate) | MIT | ZIP downloads |
| [Transformers.js](https://github.com/huggingface/transformers.js) + ONNX Runtime Web | Apache-2.0 / MIT | AI background removal (models: see [AI-MODELS.md](AI-MODELS.md)) |

## LGPL-3.0 (libheif)

libheif-js is used **unmodified** and is loaded as its own file (`libheif-bundle-*.js`, inside a dedicated worker) only when a HEIC file is opened; it is not compiled into PicToolkit's own code. You can replace it with your own build of libheif-js by swapping that dependency and rebuilding. Source code: <https://github.com/strukturag/libheif> and <https://github.com/catdad-experiments/libheif-js>. Full license text: `node_modules/libheif-js/LICENSE`.
