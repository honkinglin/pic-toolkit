# Chrome Extension plan

**Verdict: worth doing, after the web MVP.** Reasons: it reuses `@pic-toolkit/core`, increases discovery (Chrome Web Store), and enables flows the website can't (right-click on any web image).

## Features (MV3)
1. Context menu on images: *Save as PNG / JPG / WebP*, *Copy as PNG*, *Open in PicToolkit*.
2. Popup: drag & drop quick convert/compress.
3. Page tools: extract favicon / og:image / all images on page; generate icons from the current site's favicon.
4. Side panel hosting the full web app (offline bundle).

## Tech
- Vite + `@crxjs/vite-plugin`, TypeScript, shares i18n JSON with the site.
- Processing in an offscreen document (MV3 service workers have no DOM/canvas).
- Permissions kept minimal: `contextMenus`, `downloads`, `activeTab`, `offscreen`; no host permissions by default.
- Same MIT license, same privacy promise: no network calls.
