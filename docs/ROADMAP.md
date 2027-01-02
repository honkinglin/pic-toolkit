# Roadmap / 开发计划

> Legend: ✅ done · 🚧 in progress · 📝 planned · 💡 idea (open for discussion)

## Product principles / 产品原则
1. **Privacy first / 隐私优先** – all processing runs in the browser (Canvas / WASM / Web Worker). No upload, no server cost, works offline.
2. **Zero friction / 零门槛** – no sign-up, no watermark, no limits. Drop → tweak → download.
3. **One tool, one URL / 一个工具一个页面** – every tool has its own SEO-friendly static page (`/convert`, `/zh/convert`…).
4. **Bilingual / 中英双语** – English default, Chinese via `/zh/`. All strings live in `src/i18n/*.json`.
5. **Reusable engine / 引擎可复用** – logic lives in `src/core` (no UI, checked in CI), so it can become a package again if a CLI or app needs it.

## Phase 0 – Foundation / 基础 ✅
- ✅ pnpm project (was a monorepo until 2026-12; folded into one package when the extension was dropped)
- ✅ Astro static site, React islands, i18n (en/zh), hreflang, sitemap
- ✅ Core: decode, resize, encode (PNG/JPEG/WebP), ICO builder, ZIP, icon-pack presets
- ✅ Tools: Converter, Compressor, Resizer, Favicon/App-icon generator
- ✅ Unit tests (vitest), OSS docs

## Phase 1a – Engine ✅
- ✅ Web Worker pool (`WorkerPool`), main thread never blocks
- ✅ WASM codecs via `@jsquash`: MozJPEG, WebP (lossy and lossless; half-transparent pixels read exactly through WebGL, `src/core/pixels.ts`), **AVIF output**, OxiPNG, Lanczos3 resize
- ✅ SVG input (rasterized on main thread, then sent to workers)

## Phase 1 – MVP polish / 完善 MVP (next)
- 📝 CI (lint, typecheck, test, build) + deploy to Cloudflare Pages / Vercel (config in `docs/DEPLOY.md`)
- ✅ Codec warm-up on demand (`pool.warmup`) + "Loading encoder…" indicator, per-file queued/processing states, batch progress bar
- ✅ Cancel a running batch (converter, compressor, resizer, watermark, PDF): queued jobs are dropped, running WASM jobs stop by replacing their worker
- ✅ Compress to a target file size: best quality under the limit, scaling down only when needed (aims for quality ≥ 60 then)
- 📝 Real byte-level download progress for the big AVIF wasm
- ✅ HEIC/HEIF input (iPhone photos) in every tool: native decoder on Safari, libheif (LGPL-3.0, lazy-loaded worker) elsewhere
- 📝 GIF/APNG first-frame, TIFF input
- ✅ Paste (Ctrl/⌘+V anywhere, or the paste button for phones and mouse users), folder drop (read recursively, natural order), remembered settings per tool (localStorage: converter, compressor, resizer, watermark, images → PDF, beautifier, ID photo)
- ✅ Dark/light toggle, keyboard and screen reader support (2026-12 audit: axe clean on every tool, empty and with a file, light and dark), Lighthouse 100 on the pages measured. 📝 Painting in the object eraser from the keyboard
- ✅ Cross-origin isolation (COOP/COEP): multithreaded ONNX Runtime and AVIF, ~2–2.5× faster on CPU
- ✅ PWA: installable (manifest per language, install button, maskable icons); service worker generated at build (`scripts/sw.js`) caches every page, the app shell and the codecs on the first visit (~6.5 MB compressed; pages only with Data Saver), network-first pages, cache-first hashed assets and AI runtimes, and answers the AI tools' host probes from cache so downloaded models load offline. "Ready to work offline" notice (once), "new version, reload" notice for a page from an older build, update check when a tab comes back (hourly at most)
- ✅ Playwright smoke tests: one per tool on the production build, external hosts blocked (tests the self-hosted AI fallback), in CI

## Phase 2 – Tool expansion / 工具扩展
| Tool | Notes |
|---|---|
| ✅ PNG/JPG → **SVG** (vectorize) | ImageTracer.js in a worker; color & B/W modes, palette size, detail slider. Own painting order (`trace.ts`): small areas absorbed by their neighbors, shapes stacked instead of cut out, seams covered, so no see-through gaps. 📝 Upgrade to VTracer WASM for cleaner curves |
| ✅ SVG → PNG/JPG/WebP, SVG optimizer (`/svg-optimizer`) | Converter draws SVGs at 512/1024/2048/4096 px on the longer side (and at the target size when resizing, never scaled up). Optimizer: svgtidy in a worker; precision 1–5, responsive (removeDimensions), keep IDs, pretty print; side-by-side preview, per-file and total savings, paste code, copy, ZIP. 📝 Code view/diff, gzip size, SVG sprite |
| ✅ Auto format (compressor) | `smallest.ts`: WebP, AVIF (quality converted, see `packQuality`), lossless WebP and the original compete per file; a lossy copy must save 5% over an exact one. With a size limit: original or lossless if they fit, else the one that keeps the most pixels, then quality. |
| ✅ Responsive images for websites (`/image-pack`) | `responsive.ts`: widths × AVIF/WebP + one JPG/PNG fallback, `<picture>` code with `srcset`/`sizes` and reserved space, ZIP. The quality slider is converted for AVIF so both formats look about the same (matched by SSIM). First frame only for animations. 📝 Animated sets, `<img>`-only and framework code (Next.js, Astro) |
| ✅ Crop / rotate / flip | draggable crop box, aspect presets, circle crop, 90° rotate, flip, platform size presets (Xiaohongshu, Douyin, WeChat cover, Bilibili, Instagram, Story, YouTube, X, LinkedIn) exported at exact pixels. 📝 Straighten (free-angle) rotation, keyboard nudging |
| ✅ Image compare (`/compare`) | `CompareView`: divider fixed to the visible area, zoom 100–400%, both pictures clipped (transparency safe); also used for finished files in the converter, compressor and resizer, and for the results of background removal, the upscaler and the vectorizer. Differences view: per-pixel largest channel difference (`pixelDelta`), adjustable level, share of pixels; compared at up to 16 MP. |
| ✅ Merge images | vertical / horizontal / grid, match largest/smallest/original, gap, margin, background, pointer-drag reorder (touch-friendly), auto scale-down past canvas limits. 📝 CSS sprite sheet output |
| ✅ Filters and color (`/filters`) | `tone.ts`: one set of tables and a saturation step, in the encoding worker at full size (24 MP photos included) and on a small copy for the preview; Safari has no canvas filters. Order: auto levels (per photo), filter with strength, own adjustments. Every curve rises, checked by test. 📝 Sharpness and noise (the preview would have to match at full size), grain, different settings for single photos, `.cube` LUT files |
| ✅ Photo collage (`/collage`) | `collage.ts`: a template is a tree of splits, so gaps are equal and every line can be moved. 5–8 layouts for each number of photos up to 9 (6 for 2, 1 for 1), 4 even ones up to 20. Photos cover their cells; drag to move, zoom 1–4×. Gap, margin and corners in thousandths of the width. 📝 Text, blurred background, fit the whole photo in, faces kept in view |
| ✅ Stitch screenshots (`/long-screenshot`) | `stitch.ts`: rows as 64 brightness averages, every shift tried on a quarter of the rows, the best on all; only rows with detail count, at least 60% must match. Cut in the middle of the shared part, so fixed bars and floating buttons near the edges drop out. Pictures out of order are chained by match score (up to 20). Exact to the row on phone screenshots, also JPG 50% and scaled ones, under 50 ms a pair on a laptop. Joints adjustable; film subtitle strips. 📝 Sideways scrolling, splitting very long results |
| ✅ Image to text (OCR) | PaddleOCR PP-OCRv4 mobile (det 4.7 MB + rec 10.9 MB, Apache-2.0) on ONNX Runtime Web in a worker. DB post-processing (connected regions → min-area rect → unclip), lines straightened with the scanner's homography warp, CTC decoding with the dictionary read from the model's metadata; dropped spaces between Latin words restored from the space-class probability. Reading order, paragraph breaks from vertical gaps, join-into-paragraphs. Self-hosted model fallback. 📝 Rotated/upside-down pages (angle classifier), PDF input, more languages (Japanese, Korean), tables |
| ✅ Document scanner | paper detection (Otsu + largest bright region, corners from diagonal/axis extremes), draggable corners with a loupe, homography warp (bilinear), paper-color normalisation for shadows (Enhanced / Gray / B&W), page shape as photographed or A4, multi-page reorder, PDF/JPG/PNG. No OpenCV. 📝 Move the full-size render to a worker, curved-page (book) flattening, live camera edge detection |
| ✅ Images → PDF | pdf-lib (MIT, lazy-loaded). A4 / Letter / fit-to-image, auto orientation, margins, JPG/PNG embedded losslessly, EXIF-rotated photos fixed, optional compact mode. 📝 page numbers, password protection |
| ✅ PDF → images | pdf.js (Apache-2.0, lazy-loaded; fonts, CMaps and codec WASM self-hosted under `/pdfjs/<version>/`). Page thumbnails, page picker and ranges, 72/150/300 DPI, PNG/JPG/WebP, password-protected PDFs, per-page or ZIP download, cancel. Pages rendered on the main thread, encoded in workers in parallel. |
| ✅ GIF tools | gifuct-js (MIT) decodes to full frames with disposal applied like browsers (0/10 ms delays shown as 100 ms); gifenc (MIT) encodes with a palette per frame, 1-bit transparency (every frame disposes when any is transparent), delays rounded to 10 ms (min 20). Make (contain-fit to the first image, fill color), split (PNG per frame, ZIP), compress (scale, colors, keep 1 in N frames with merged delays). Worker-based, debounced live re-encode. ✅ Animated WebP in and out (`src/core/webp-anim.ts`): own container reader/writer around the WebP codec; only the changed area of each frame is stored, frames with up to 256 colors also tried lossless and the smaller kept; also in the converter (GIF ⇄ WebP, resize, size limit) and video tool. 📝 APNG output, crop/reverse, dithering |
| ✅ Video → GIF (`/video-to-gif`) | The browser decodes the video (`<video>`: MP4/H.264, WebM, MOV where supported); each frame is taken by seeking to its time, so the GIF doesn't depend on playback or dropped frames. Trim (start/end), 5–20 fps, 240–640 px (never enlarged), 0.5–2× speed, 256/128/64 colors, loop. Delays rounded on the running total so 15 fps stays on time. MediaRecorder WebMs (no stored duration) handled. Capped at 60 M frame pixels (~240 MB). Encoded with the GIF tools' worker. Format pages `/mp4-to-gif`, `/mov-to-gif`, `/webm-to-gif` (en + zh; copy for video: sound, 256 colours, size, HEVC on MOV, WebM without duration). 📝 Animated WebP output, crop, text overlay |
| ✅ Watermark | text or logo, 9 positions or tiled, size/opacity/rotation/spacing relative to each image, batch ZIP export keeping original formats. 📝 Multi-line text, custom fonts, batch rename |
| ✅ Screenshot beautifier | gradient/solid/transparent background, padding, rounded corners, soft/strong shadow, Mac window or browser frame (light/dark), aspect ratios 1:1, 4:3, 16:9, 9:16, 4:5; sizes scale with the screenshot so every capture looks the same; output capped at 16.7 MP (Safari); PNG/JPG/WebP or copy to clipboard. 📝 Image background (blurred wallpaper), tilt/3D, device mockups |
| ✅ Grid splitter | 3×3 and other grids up to 10×10 with exactly equal square pieces and a movable frame, long image → pages (3:4, 9:16, 4:5, 1:1), ZIP or Web Share (save to Photos on phones). |
| ✅ Color picker / palette extractor | loupe on the full-resolution pixels, click to keep (16), EyeDropper API where available; palette by a variance-split median cut (cuts where the two halves separate best, so small distinct colors survive) on a ≤200 px copy, with each color's share; HEX/RGB/HSL, CSS variables, palette PNG. 📝 Contrast checker, named colors, Tailwind/ASE export |
| ✅ Photo metadata (privacy) | reads EXIF/GPS/XMP/IPTC/comments/extra images from JPEG, PNG, WebP, HEIC, AVIF; strips them losslessly (segments dropped, HEIC/AVIF items zeroed in place), keeps orientation and color profile. Verified against Apple ImageIO. |
| ✅ Annotate (`/annotate`) | `annotate.ts`: arrow, box, ellipse, text (outlined or on a colored box), auto-numbered steps, highlighter, pen. Marks stay editable (move, reshape, recolor, retype) with undo/redo; sizes relative to the image; long screenshots shown at full width and scrollable; keyboard and touch. 📝 Mosaic as a mark, crop, meme captions, date stamps from EXIF |
| ✅ Blur & redact | mosaic, blur (block average + smooth upscale, so detail is destroyed, not just softened) or solid box; draw/move/resize boxes, undo, keyboard delete; exported image carries no metadata. Find faces: MediaPipe Face Landmarker (already self-hosted for ID photos) on the whole image and on overlapping tiles (½, ¼, … of the short side, down to 256 px; ~45 px faces) so small faces in group photos are found; face meshes padded to the head, duplicates merged; boxes stay editable. 📝 Auto-detect text and QR codes, a dedicated long-range face detector for crowds |
| ✅ Base64 ⇄ image, data-URI | image → data URI / Base64 / HTML / CSS / Markdown (original bytes, type sniffed); Base64 → image accepts data URIs, bare, quoted, `url(...)`, line-wrapped and URL-safe input, type from magic bytes. |
| 📝 `.icns` (macOS) and `.ico` (Windows) with full size ladders, Electron/Tauri icon pack | desktop app icons |
| 📝 Image diff / compare slider | |

## Phase 3 – AI tools (local, opt-in download) / AI 工具
- ✅ **Background removal** (transformers.js in a worker; MODNet + BiRefNet-lite, byte-level download progress, auto fallback; MODNet and ONNX Runtime also self-hosted; see `docs/AI-MODELS.md`). 📝 Brush to refine edges, batch mode
- ✅ **ID photo maker**: camera capture (getUserMedia, framing guide, 3 s timer) or upload; MODNet cut-out; auto framing: chin/eyes from MediaPipe Face Landmarker, crown from the matte, silhouette fallback; China 1/2-inch, passport, ICAO 35×45, US 2×2, Canada, Japan, custom; white/blue/red/custom background; drag/zoom adjust; 300 DPI JPEG and 6-inch/A4 print layouts.
- ✅ **AI upscaler**: Swin2SR (Apache-2.0) on ONNX Runtime Web in a worker, WebGPU with WASM fallback. ×2 "faithful" (lightweight, 8 MB) and ×4 "enhance" (real-world BSRGAN-PSNR, 53 MB, self-hosted in parts; WebGPU only). Tiled with a 16 px margin (no seams), progress per tile with time left, cancel; drag-to-compare against a plain resize, 100% view; output capped at 16.7 MP (inputs reduced first). Speed test in `docs/AI-MODELS.md`. 📝 Face-aware restore (GFPGAN-class models are not MIT/Apache), denoise, batch, a faster ×4 model
- 📝 Denoise
- ✅ **Object eraser**: MI-GAN 512 Places2 "pipeline v2" ONNX export (MIT, 28 MB, self-hosted in two parts) on ONNX Runtime Web in a worker. Brush strokes on a preview-size layer; each stroke is erased on release, sending only the strokes' area plus context at full resolution (the model crops and resizes internally); hole grown a few pixels so object edges don't leave a halo. Undo (per-area patches), restore, hold-to-compare, export keeping the original format. 📝 Brush/rectangle/lasso modes, zoom for small details, a bigger model (LaMa) as an option for large areas
- 💡 Optional self-hosted API mode for heavy models

## ID photo – next steps / 证件照后续
Shipped in 2026-12: camera or upload, MODNet cut-out, face-landmark framing, 10 sizes + custom, background colors, print layouts. Next, in order:

**P1 – make it dependable / 先把可靠性做扎实**
- 📝 Real-device camera testing (the simulated camera passes in WebKit, Safari's engine): iOS Safari, Android Chrome, WeChat / QQ in-app browsers. ✅ There, a bar suggests "open in browser" and copies the link (`src/lib/inapp.ts`)
- ✅ Every model (MODNet, BiRefNet-lite in parts) and the ONNX Runtime WASM are also served by the site (fallback when huggingface.co / cdn.jsdelivr.net are unreachable, as in mainland China); hf-mirror.com dropped (unreadable from a page)
- ✅ File-size limit for upload forms (min/max KB): highest JPEG quality in range at the exact pixel size (`fitJpegBytes`); never pads a file to reach a minimum, says so instead. Custom sizes in pixels
- ✅ Compliance checklist (`src/core/idcheck.ts`): head height, space above, eye line (US), centering, tilt, pose, eyes open, expression, person complete, resolution, background, with ✅/⚠️ per item. Thresholds set on six studio portraits; closed eyes not yet tried on a real photo. ✅ Straighten a tilted head (one click or slider). ✅ Light on the face (`faceLight`): one-sided shadow (over 1 stop, relative, so independent of skin color), too dark, burnt out; not yet tried on dark skin or phone photos. 📝 Glasses, shadows behind the head
- ✅ Hair-edge quality (`src/core/fringe.ts`, runs after every cut-out, also in background removal): the subject's own color for semi-transparent pixels (blur fusion), and alpha refined from the colors where subject and background differ. Edge error down 19–44% on six studio portraits placed on green, blue, white and tan walls; not yet tried on phone photos

**P2 – more coverage / 覆盖更多场景**
- ✅ "Online sign-up" presets: 295×413 px ≤ 200 KB, 295×413 px 20–100 KB, US visa DS-160 600×600 ≤ 240 KB. Exam rules differ by province and year, so presets are common combinations with a note to check the notice, not per-exam claims
- 📝 More presets with exact pixel + KB rules once confirmed from official notices: social-security card, driving licence; visas for more countries; preset search
- ✅ Live framing hints while shooting (`src/core/framing.ts`): distance (also by the pixels the photo needs), position, pose, tilt, more than one person, light; one hint at a time. Tested with a drawn face in a simulated camera, not yet on phones. ✅ Automatic shot when lined up (off by default): stops when you move, skips frames with closed eyes
- ✅ Print layouts: two sizes on one sheet (`layoutMixed`, e.g. 5 × 1 inch + 4 × 2 inch on 6-inch paper), outline or corner marks for cutting, PDF at the paper's real size, 3.5×5 / 4×6 / 5×7 in photo paper and A4

**Not planned / 暂不做**
- ❌ Outfit swap (formal suit) – needs a generative model; heavy and hard to keep local
- ❌ Beauty filters – most authorities forbid retouching ID photos

## Phase 4 – Distribution / 分发
- ❌ Browser extension: built, then dropped (2026-12) to focus on the website
- 📝 CLI (`npx pic-toolkit convert ...`) powered by `sharp`, sharing preset definitions with core
- 💡 Desktop wrapper (Tauri) for offline & very large files
- 💡 Public npm package `@pic-toolkit/core` + docs/examples

## Phase 5 – Growth & monetization / 增长与变现
- ✅ SEO "A to B" pages generated from a format matrix (`src/i18n/pairs.ts`): 33 pairs in both languages, copy built from per-format facts and what the converter really does, FAQPage + WebApplication JSON-LD, internal links. ✅ Open Graph images for every page (`pnpm og`). 📝 Per-tool FAQ copy, more pairs (BMP, TIFF inputs)
- 📝 More locales (ja, es, pt, de, ko…) – contributions welcome
- 📝 Privacy-friendly analytics (Plausible/Umami), cookie-less
- 📝 Ads: keep a single `<AdSlot>` component; **ads never overlap tools**, lazy-loaded, disabled by env flag. Add GitHub Sponsors / Buy-me-a-coffee as an alternative
- 📝 Community: issue templates, good-first-issue labels, release notes, Discussions

## Non-goals / 非目标
- No account system, no server-side storage of user images.
- No dark patterns (fake download buttons, forced waits).
