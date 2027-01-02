# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added
- **Filters and color** (`/filters`): 11 filters with adjustable strength, automatic light, and sliders for brightness, contrast, highlights, shadows, saturation, warmth, tint, fade and dark corners. The same look goes on a whole set of photos, at full size, saved as JPG, PNG or WebP. Nothing is uploaded.
- **Photo collage** (`/collage`): up to 20 photos in one picture, with several layouts for each number of photos and seven shapes from 1:1 to 9:16. Drag the lines between photos to resize them, drag or enlarge a photo inside its cell, and set the gap, margin, rounded corners and background. Works with mouse, touch and keyboard; saves JPG, PNG or WebP. Nothing is uploaded.
- **Stitch screenshots** (`/long-screenshot`): several screenshots of a scrolled page or chat become one long picture. Overlaps are found and removed, title and tab bars that repeat are kept once, and pictures picked in the wrong order are sorted. Every joint can be set by hand; where no overlap is found it says so. A second mode joins film stills by their subtitles. Runs on your device.
- **Annotate images** (`/annotate`): arrows, boxes, ellipses, text, step numbers that count by themselves, a highlighter and a pen, for screenshots and photos. Every mark can be moved, reshaped, recolored and retyped afterwards, with undo and redo. Copy the result or download it as PNG, JPG or WebP. Works with touch and from the keyboard; nothing is uploaded.
- **More paper sizes for ID photo sheets**: 5-inch (3.5×5 in) and 7-inch (5×7 in) photo paper, next to 6-inch (4×6 in) and A4, with one or two photo sizes on a sheet. A note says when a photo is too big for the chosen paper.
- **Note inside WeChat and QQ**: their built-in browsers often can't save files or use the camera, so a bar explains how to open the page in a real browser, with a button to copy the link. Once closed it stays away for the visit, until a file is saved or the camera fails.
- **Two sizes on one ID photo sheet**: for example 5 one-inch and 4 two-inch photos on 6-inch paper, each size framed by its own rules, with a note if the second one breaks any. Cutting guides as an outline, corner marks or none; the sheet downloads as JPG or as a PDF page of the paper's real size.
- **Automatic shot in the ID photo camera** (off by default): once your face is lined up the countdown starts by itself, stops if you move out of place, and the photo waits for open eyes. Tap the shutter to cancel.
- **Live hints in the ID photo camera**: one hint at a time while you line up the shot: closer or further back, left, right, up or down, look straight, head upright, only one person, too dark, too bright or a shadow on one side. The oval turns green when all is well. Runs on your device; if the face detector can't load, the camera works as before.
- **Auto format in the compressor**: tries WebP, AVIF and lossless WebP on each file at a matching quality and keeps the best one, or the original (without its metadata) when it is already small. Works by quality and with a size limit; animations stay animated.
- **Responsive images for websites** (`/image-pack`): one picture (or many) as several widths in AVIF and WebP, a JPG or PNG for old browsers, and the `<picture>` code to paste, with the folder, the width on the page and lazy loading to choose. Everything in one ZIP. Pictures are never enlarged.
- **Lossless WebP** in the converter, compressor and resizer: every pixel stays the same, for screenshots, icons and logos. In our samples a screenshot, a web page and an icon came out 37–55% smaller than as PNG.
- **Animated WebP**: GIF to WebP and WebP to GIF keep every frame, its timing and the number of repeats (also when resizing or compressing to a size limit); the GIF tool opens animated WebP files and makes or compresses to WebP; video clips can become WebP. In our samples the WebP was 66–86% smaller than the GIF. New pages `/webp-to-gif` and `/mp4-to-webp`.
- **GIF as a target in the converter**, and a note when a still format would keep only an animation's first frame.
- **Light checks in the ID photo checklist**: a shadow on one side of the face, a face that is too dark, or parts burnt out to white. The sides are compared with each other and darkness is judged by the highlights, so skin color doesn't count.
- **Compare in PNG to SVG**: the traced SVG and the original on top of each other with the divider, zoom and differences view, instead of two small pictures side by side.
- **Differences view** in the comparison (compare tool, converter, compressor, resizer): marks the pixels that changed in red, stronger where they changed more, with their share of the picture and a slider to ignore small differences.
- **Image compare** (`/compare`): two images on top of each other with a divider to drag; zoom to 100, 200 or 400% with the divider always in reach, swap sides, see the change in file size. Pictures of different sizes are lined up. The converter, compressor and resizer have a compare button on every finished file.
- **ID photo straightening**: when the check finds a tilted head, one click levels the eyes; a slider turns the photo by up to 30° either way. Framing and the checks follow, including a warning when turning leaves an empty corner.
- **ID photo check**: a checklist under the photo, updated as you move it: head size, space above the head, eye height (US), face centered, head upright, facing the camera, eyes open, neutral face with the mouth closed, head and shoulders complete, resolution, background. Shows the measurement and the accepted range (published rules for Chinese, US and Canadian documents, common practice elsewhere) and what to do about each problem. An estimate made on your device, not an official decision.
- **Keyboard and screen readers**: crop, grid and redaction boxes move with the arrow keys and resize with Shift + arrows (new "Add a box" button in Blur & redact); the color picker's magnifier, the upscaler's before/after comparison and the scanner's page list work from the keyboard; arrow keys switch options in every option group; Escape closes the camera. Screen readers hear when work starts, finishes or fails. Skip link, main landmark, heading order, contrast and button size fixed.
- **Link preview images**: sharing any page now shows a picture with the tool's name and icon (or the two formats of a format page), in the page's language, on networks that read Open Graph tags. 124 images, drawn by `pnpm og` and committed; a test fails when a page's text changes and its image wasn't redrawn.
- **SVG optimizer** (`/svg-optimizer`): make SVG files smaller with [svgtidy](https://github.com/honkinglin/svgtidy) (removes editor metadata and comments, shortens numbers and paths). Original and optimized side by side, savings per file and in total, decimal places, responsive (no width/height), keep IDs, readable formatting; drop files or paste code, copy the result or download (ZIP for several).
- **SVG to PNG/JPG/WebP at the size you need**: the converter draws SVGs at 512, 1024, 2048 or 4096 px on the longer side, and resizing an SVG draws it at the target size instead of enlarging a smaller picture.
- **Video to GIF** (`/video-to-gif`): turn an MP4, WebM or MOV clip into an animated GIF. Pick the start and end, the frame rate (5–20 fps), size, speed (0.5–2×) and colors; see the frame count and length before making it; cancel any time. Works with screen recordings made in the browser too. Settings are remembered.
- **MP4, MOV and WebM to GIF pages** (`/mp4-to-gif`, `/mov-to-gif`, `/webm-to-gif`, also in Chinese): the video tool with a how-to, MP4/MOV/WebM vs GIF, what to expect (no sound, 256 colours, bigger files, iPhone HEVC videos) and an FAQ with structured data. Linked from the video tool.
- **Paste and folders**: a paste button in the drop zone reads an image from the clipboard (phones, mouse users); Ctrl/⌘+V still works anywhere, now once even where a page shows two drop zones. Drop a whole folder and every image in it (and its subfolders) is added, in name order.
- **Settings are remembered**: the converter, compressor, resizer, watermark, images → PDF, screenshot beautifier and ID photo maker open with the options you used last (stored in your browser only). Format pages still preselect their own target.
- **Offline and update notices**: says once when the site is ready to work offline, and offers to reload when a page left open is from an older version (its files may be gone after an update).
- **"Any object" background removal works without Hugging Face**: BiRefNet-lite (115 MB) is now served by the site too, in parts, like the other models.
- **Works offline, installs as an app (PWA)**: a service worker caches every page, the app shell and the image codecs on the first visit, so all tools work without a connection; AI tools too, once their model has been downloaded (it already was kept, but the pages and runtimes weren't, so "works offline afterwards" wasn't true until now). Install button in the header where the browser supports it, app manifest in English and Chinese, app icons. Pages are always fetched fresh when online.
- **ID photo file-size limit and online sign-up sizes**: set the min/max KB an upload form asks for and the photo is saved at the highest quality inside that range, at the exact pixel size (never padded to reach a minimum: it tells you instead). New "Online sign-up" presets (295×413 px ≤ 200 KB, 295×413 px 20–100 KB, US visa DS-160 600×600 ≤ 240 KB) and custom sizes in pixels; the size and quality of each export are shown.
- **Format pages** for every conversion the site can do (33 pairs × English and Chinese, e.g. `/heic-to-jpg`, `/zh/png-to-webp`, `/png-to-svg`): the converter with the target preselected, a how-to, the two formats compared, notes on what changes (transparency, animation, metadata, ICO sizes), an FAQ with FAQPage structured data, and links to related pairs. Linked from the converter, the vectorizer and the home page's quick conversions; all in the sitemap.
- **Browser smoke tests** (Playwright, `pnpm test:e2e`, in CI): every tool page opens, and each tool is run once on a generated input and its download checked (format, size, contents), with all external hosts blocked so the self-hosted AI models are what's tested.
- **AI upscaler**: 2× "faithful" (8 MB model) or 4× "enhance" (50 MB, sharper for blurry or compressed photos) with Swin2SR, on WebGPU where available (CPU fallback offers 2×). Seamless tiling with progress and time left, cancel, drag-to-compare with a plain resize, 100% view, PNG/JPG/WebP export. Models self-hosted like the others.
- **Color picker & palette**: hover with a magnifier to read any pixel, click to keep colors, pick from anywhere on screen (EyeDropper, Chrome/Edge), and get the image's dominant colors with their share. HEX/RGB/HSL, copy all, CSS variables, palette image.
- **Image ⇄ Base64**: an image to Base64, data URI, HTML, CSS or Markdown; or paste Base64 / a data URI (also bare, URL-safe or line-wrapped) to preview and download the image, with its type detected from the bytes.
- **GIF tools**: make an animated GIF from images (order, frame duration, size, fill color, colors, loop), split a GIF into PNG frames (one or all as ZIP), and compress a GIF (scale, colors, drop frames) with a before/after size. Runs in a worker.
- **Screenshot beautifier**: put a screenshot on a gradient or solid background with rounded corners, a shadow and a Mac window or browser frame (light or dark), at a fixed aspect ratio if needed (1:1, 4:3, 16:9, 9:16, 4:5). Download as PNG/JPG/WebP or copy to the clipboard.
- **Blur & redact: find faces**: one click adds a box over every face, small faces in group photos included (MediaPipe, runs locally; boxes can be moved, resized or deleted).
- **Object eraser**: paint over people, objects, text or watermarks and AI fills in the background, at the photo's full resolution (MI-GAN, 27 MB, downloaded once; painting works while it downloads). Undo, restore, hold to compare, PNG/JPG/WebP export.
- **Image to text (OCR)**: Chinese and English text from photos, screenshots and scans, in the browser (PaddleOCR PP-OCRv4, 16 MB, downloaded once). Text boxes on the image (click one to copy that line), editable result, copy all, TXT download, keep line breaks or join into paragraphs.
- **AI tools work without Hugging Face or jsDelivr**: the portrait cut-out model (MODNet) and ONNX Runtime are also served by the site and used when those hosts are unreachable (e.g. in mainland China). Unreachable hosts are detected in seconds instead of waiting for a download timeout.
- **Document scanner**: finds the paper in a photo, straightens it, removes shadows (enhanced, grayscale or black & white) and saves a multi-page PDF or images. Corners can be adjusted with a magnifier.
- **Remove photo metadata**: see what a photo reveals (GPS location, camera, date, owner, serial number, embedded thumbnail, XMP/IPTC, extra images) and strip it in bulk without re-compressing. JPEG, PNG, WebP, HEIC and AVIF; orientation and color profile are kept.
- **Blur & redact**: hide areas with a mosaic, blur or solid box; the saved image has no metadata.
- **Grid splitter**: 3×3 and other grids with equal square pieces, long images to pages, ZIP or save to Photos (Web Share) on phones.
- **Platform sizes** in Crop & rotate: Xiaohongshu, Douyin, WeChat cover, Bilibili, Instagram, Story, YouTube, X, LinkedIn, exported at exact pixels.
- **ID photo maker**: take a photo with the camera or upload one; background color, China/ICAO/US/Canada/Japan sizes or custom, automatic framing (MediaPipe face landmarks for chin and eyes, self-hosted) with manual adjust, 300 DPI JPEG and 6-inch or A4 print layouts.
- **PDF to images**: thumbnails, pick pages or ranges, 72/150/300 DPI, PNG/JPG/WebP, password-protected PDFs, ZIP download. pdf.js and its fonts/CMaps are served from the site itself.
- **Compress to a target size** (e.g. under 200 KB): highest quality that fits, scaling down only when needed; shows the quality used.
- **HEIC/HEIF input** (iPhone photos) in every tool, decoded off the main thread.
- **Cancel** running batches in the converter, compressor, resizer, watermark and images-to-PDF tools.
- Vercel deployment config (`vercel.json`); the production domain is detected automatically for canonical URLs and the sitemap.

### Changed
- **SVG optimizer runs on [svgtidy](https://github.com/honkinglin/svgtidy)** (Rust, WASM) instead of SVGO. On 166 SVG files at hand the results were 53% smaller than the originals (SVGO: 38%), without visible changes in Chrome or Safari's engine. Titles, descriptions and scripts stay.
- The browser tests also run in WebKit, Safari's engine, locally and on GitHub.
- **Cleaner hair and edges in background removal and ID photos**: the rim of the old background's color (green, blue, white) around hair and soft edges is gone, and single strands show where there was a haze.
- Background removal and the upscaler show their result with the new compare slider: zoom to 400%, and on phones the divider can be moved while zoomed in.
- hf-mirror.com is no longer used as a model host: browsers outside mainland China can't read it (redirect without CORS), and every model is on the site.
- **AI tools and AVIF encoding are 2–2.5× faster without a GPU**: pages are now cross-origin isolated (COOP/COEP headers), so ONNX Runtime and the AVIF encoder use several threads.
- The repo is a single package now (the browser extension was dropped): the site lives at the root, the image engine in `src/core` (imported as `@core`, kept UI-free by `pnpm check:core` in CI). One `package.json`, `tsconfig.json` and `vercel.json`.

### Fixed
- **Transparent background swatch** (merge, icons, background remover): it looked the same as white, and now shows a checkerboard.
- **Clicks lost while an encoder loads** (converter, compressor, resizer, responsive images): the "Loading encoder" line pushed the options below it down and up again, so a quick click could miss its button. It now sits next to the title and nothing moves.
- **Video to GIF or WebP**: in Safari on a busy device, a frame was now and then the same picture as the one before, a tiny stutter. Each frame now waits until its own picture is shown.
- **SVG optimizer**: downloading or copying right after changing a setting could still give the result of the old settings.
- Large photos on iPhones up to iOS 17: crop, watermark, merge, blur & redact, object eraser, grid, scanner, background removal, ID photo and large PDF pages could give a blank picture for photos over 16.7 megapixels. The tools now check what the device can draw and scale the picture down only where they must; crop, watermark, merge, redact, eraser and grid say so. HEIC photos of that size keep every pixel.
- Safari and iPhones: photos over 16.7 megapixels (24 MP is the iPhone 15's default) are read in strips when converting, compressing or resizing, as iPhones up to iOS 17 leave larger canvases blank; tapping a text field no longer zooms the page in; dragging on a picture no longer selects text or opens the image menu; saved files stay available while Safari asks whether to download.
- The watermark tool was wider than the screen on phones.
- AI tools gave up after 5 seconds when the last server they can use was slow to answer; it now gets 20.
- Object eraser: the site's own copy of the model was missing from new builds after its author rewrote the repository's history, so the tool failed where Hugging Face is unreachable. A build now falls back to the latest file with the same checksum.
- When a part of the site failed to load, converting and compressing could wait forever; the file is now marked as failed and can be tried again.
- ID photo camera: the on-screen frame for square photos (US 2×2 in) was drawn too tall; it now has the shape of the photo.
- PNG output changed the colors of half-transparent pixels slightly; they are now kept exactly.
- GIF to WebP kept only the first frame of an animation.
- PNG to SVG: photos and shaded pictures came out with see-through specks and hairlines (up to 16% of the pixels in portraits). Pictures without transparency now have none, transparent ones very few; colors are closer to the original and files usually smaller.
- Background removal: after choosing another picture, the previous cut-out was shown until the new one was ready.
- ID photos: the automatic framing put the eyes too low for the US rule (1⅛–1⅜ in from the bottom) for about half of the people tested; the head now sits higher in US sizes. The EU/UK/Schengen size aims for a 33 mm head, inside both the UK (29–34 mm) and the usual Schengen (32–36 mm) range.
- Background removal and ID photos failed where Hugging Face is unreachable: since the object eraser, the site's own copy of MODNet was published only in parts, which transformers.js can't read. Only models loaded through our own downloader are split now, the build fails if any other file is over the host limit, and model URLs moved to `/models/hf/r2/` so no cached 404 is reused.
- The camera was blocked on the live site by the `Permissions-Policy` header; it now allows the site itself (`camera=(self)`).

## [0.1.0] - 2026-12-10

First public release. Ten tools, all running locally in the browser, in English and Chinese.

### Added
- **Format converter**: PNG, JPG, WebP, AVIF and ICO, batch with ZIP download, codecs in WebAssembly workers.
- **Compressor** and **resizer** with live size comparison.
- **Favicon & app icons**: favicon, PWA, iOS and Android packs with HTML snippet and web manifest.
- **PNG to SVG**: color and black-and-white tracing.
- **Crop & rotate**: aspect presets, circle crop, flip, 90° rotation.
- **AI background removal**: MODNet (portrait) and BiRefNet-lite (general), MIT/Apache-2.0 models downloaded once and run on-device.
- **Merge images**: vertical, horizontal or grid, with gap, margin and background.
- **Watermark**: text or logo, nine positions or tiled, batch export keeping original formats.
- **Images to PDF**: A4, Letter or image size, auto orientation, margins, lossless JPG/PNG embedding, EXIF orientation fix.
- Light and dark theme, paste from clipboard, touch-friendly drag reordering.

[Unreleased]: https://github.com/honkinglin/pic-toolkit/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/honkinglin/pic-toolkit/releases/tag/v0.1.0
