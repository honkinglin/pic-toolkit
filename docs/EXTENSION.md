# Chrome extension

`apps/extension` is a Manifest V3 extension built with Vite. It reuses `@pic-toolkit/core` (codec slice only) and the website's React components, styles and dictionaries.

## Features
- **Right-click any image → PicToolkit → Save image as PNG / JPG / WebP.** Converted with the same WebAssembly codecs as the site (MozJPEG, libwebp, OxiPNG), saved to Downloads.
- **Offline converter** (`convert.html`): the site's batch converter/compressor, bundled in the extension.
- **Popup**: opens the converter, links to the other tools on the website, shows the permission state.

## How saving works
1. The offscreen document (`offscreen.html`, MV3 workers have no DOM) fetches the image and converts it. This works for `data:` URLs, CORS-enabled images, and any image once the user has allowed all sites.
2. Otherwise the image is read from inside the page (`activeTab` + `scripting`, granted by the menu click), which covers same-origin, `blob:` and cookie-protected images.
3. If both fail, `grant.html` explains why and asks for the optional `<all_urls>` host permission, then saves.

## Permissions
`contextMenus`, `downloads`, `offscreen`, `activeTab`, `scripting`; `<all_urls>` is **optional** and only requested from the grant page or the popup. No remote code: the AI background-removal worker (which loads ONNX Runtime from a CDN) is kept out of the bundle by aliasing `@pic-toolkit/core` to `src/core.ts`. Images never leave the device.

## Develop
```bash
pnpm --filter @pic-toolkit/extension dev    # rebuilds apps/extension/dist on change
```
Chrome → `chrome://extensions` → Developer mode → **Load unpacked** → `apps/extension/dist`. After a rebuild, click the reload icon on the extension card.

## Release
1. Bump `version` in `apps/extension/public/manifest.json`.
2. `pnpm --filter @pic-toolkit/extension build` → `apps/extension/pic-toolkit-extension-<version>.zip`.
3. Upload it in the [Chrome Web Store developer dashboard](https://chrome.google.com/webstore/devconsole) (one-time US$5 registration). Store listing needs a 128×128 icon (`public/icons/icon-128.png`), at least one 1280×800 screenshot, and the privacy answers: *no data collected*; `<all_urls>` is justified as "read the image the user right-clicked, only after they ask to save it".

## Not yet
Copy image to clipboard, page tools (all images / favicon / og:image of the current page), side panel with the full app, Firefox build.
