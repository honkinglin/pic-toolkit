# PicToolkit

**Free, open-source, privacy-first image toolkit. Everything runs in your browser.**

[![CI](https://github.com/honkinglin/pic-toolkit/actions/workflows/ci.yml/badge.svg)](https://github.com/honkinglin/pic-toolkit/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**[Try it → pic-toolkit-self.vercel.app](https://pic-toolkit-self.vercel.app)** · [English](README.md) · [简体中文](README.zh-CN.md)

Stop hunting for sketchy, paywalled converters. Drop an image, get what you need – no upload, no sign-up, no watermark.

## Tools
| Tool | Status |
|---|---|
| Format converter (PNG / JPG / WebP / AVIF / ICO) | ✅ |
| Compressor (quality slider or target file size, e.g. under 200 KB; can pick the best format itself) | ✅ |
| iPhone HEIC photos as input in every tool | ✅ |
| Resizer (keep aspect ratio) | ✅ |
| Favicon / PWA / iOS / Android icon generator (ZIP + HTML snippet + manifest) | ✅ |
| Responsive images for websites (several widths in AVIF + WebP, `<picture>` code, ZIP) | ✅ |
| PNG / JPG → SVG (color & B/W tracing) | ✅ |
| SVG optimizer ([svgtidy](https://github.com/honkinglin/svgtidy)): smaller SVGs, before/after preview, precision, responsive, paste code; SVG → PNG/JPG/WebP at 512–4096 px | ✅ |
| Crop & rotate (ratios, circle crop, flip, platform sizes like Xiaohongshu, Instagram, YouTube) | ✅ |
| AI background removal (runs locally, one-time model download) | ✅ |
| AI upscaler: 2× (faithful) or 4× (enhance) with Swin2SR, WebGPU-accelerated, drag to compare | ✅ |
| Object eraser: paint over people, clutter or watermarks, AI fills the background (MI-GAN in the browser, full resolution) | ✅ |
| ID photo maker: camera or upload, passport/visa/1-inch sizes, online sign-up sizes in pixels with a KB limit, background color, auto framing, print layout on 3.5×5, 4×6, 5×7 in or A4 paper with one or two sizes (JPG or PDF) | ✅ |
| Image compare: before/after slider, zoom to 400%, differences marked in red, file size change; also in the converter, compressor, resizer and PNG to SVG | ✅ |
| Merge images (long image, row, grid) | ✅ |
| Filters and color: 11 filters, light, contrast, warmth, dark corners; one look for a whole set of photos | ✅ |
| Photo collage: layouts for up to 20 photos, movable dividing lines, crop inside each cell, gaps, corners, background | ✅ |
| Stitch screenshots into one long picture: overlaps removed, order sorted; film subtitles | ✅ |
| Watermark (text or logo, tiled, batch) | ✅ |
| Color picker & palette: pixel colors with a magnifier, dominant colors, HEX/RGB/HSL, CSS variables | ✅ |
| Format pages: `/heic-to-jpg`, `/png-to-webp`, `/png-to-svg` and 30 more, in English and Chinese | ✅ |
| Works offline and installs as an app (PWA): every tool, and AI tools once their model is downloaded | ✅ |
| Image ⇄ Base64: data URI, HTML, CSS, Markdown snippets; Base64 back to an image | ✅ |
| GIF and animated WebP: convert between them, make one from images, split into PNG frames, compress (scale, colors or quality, drop frames) | ✅ |
| Video to GIF or animated WebP: MP4, WebM or MOV; pick the part, frame rate, size, speed, colors | ✅ |
| Screenshot beautifier: gradient background, rounded corners, shadow, Mac/browser window frame, social aspect ratios, copy to clipboard | ✅ |
| Remove photo metadata: see and strip GPS location, camera, owner, thumbnail (lossless, batch, HEIC too) | ✅ |
| Annotate: arrows, boxes, ellipses, text, numbered steps, highlighter and pen; move and edit marks, undo/redo, copy to clipboard | ✅ |
| Blur & redact: mosaic, blur or solid box over faces, names, numbers; one-click face detection | ✅ |
| Grid splitter: 3×3 and other grids, long image to pages, save to Photos on phones | ✅ |
| Image to text (OCR): Chinese + English, text boxes on the image, copy or TXT, join lines into paragraphs (PaddleOCR in the browser) | ✅ |
| Document scanner: photo of a page → flat, clean scan (auto-detect paper, perspective fix, shadow removal, B&W), multi-page PDF | ✅ |
| Images to PDF | ✅ |
| PDF to images (PNG/JPG/WebP, pick pages, 72–300 DPI, password-protected PDFs) | ✅ |
| More planned | 📝 see [ROADMAP](docs/ROADMAP.md) |

## Quick start
```bash
pnpm install
pnpm dev          # http://localhost:4321
pnpm test         # unit tests
pnpm build        # static site in dist/
pnpm test:e2e     # browser smoke test of every tool, on dist/ (your installed Chrome, and WebKit = Safari's engine)
```
Requires Node ≥ 20, pnpm ≥ 10 and, for `test:e2e`, Google Chrome and `pnpm exec playwright install webkit` (or add `--project=chrome`).

## Project layout
One Astro + React site (en/zh): pages and UI in `src/`, the image engine in `src/core/` (no UI, unit-tested in `test/`), docs in `docs/` – see [ARCHITECTURE](docs/ARCHITECTURE.md).

## Contributing
Translations, new tools and bug reports are very welcome – read [CONTRIBUTING.md](CONTRIBUTING.md).

## Third-party notices
HEIC decoding uses [libheif](https://github.com/strukturag/libheif) via [libheif-js](https://github.com/catdad-experiments/libheif-js) (LGPL-3.0), shipped unmodified as a separate, lazily loaded file. See [docs/THIRD-PARTY.md](docs/THIRD-PARTY.md).

## License
[MIT](LICENSE)
