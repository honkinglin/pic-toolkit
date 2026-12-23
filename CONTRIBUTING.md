# Contributing

Thanks for helping! 谢谢参与！

## Setup
```bash
pnpm install
pnpm dev
pnpm test && pnpm typecheck && pnpm build && pnpm test:e2e   # must pass before a PR
```

Browser tests live in `e2e/` (Playwright, one test per tool, run against `dist/`). They block every
request that isn't to the site itself, so the AI tools must load from the self-hosted copies. A new
tool needs a test there: generate its input with `makeImage` instead of adding binary fixtures.
The service worker is off in tests except `e2e/pwa.spec.ts`, which checks pages, a conversion and an AI
tool offline; a new file type the tools load at run time may need a rule in `scripts/sw.js`.

## Ways to contribute
- **Translate** – copy `src/i18n/en.json` to `<locale>.json`, register it in `i18n/index.ts` and add a `pages/<locale>/` folder.
- **Add a tool** – see "Adding a tool" in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Pure logic goes to `src/core` with tests in `test/`.
- **Changed a tool's name or short text, or added a page?** Run `pnpm og` (Node 22.18+, Google Chrome, on a Mac for the Chinese font) and commit the new link preview images in `public/og`; `pnpm test` fails until you do.
- **Fix bugs / improve docs.**

## Rules
- Privacy: no network calls with user images, ever. Downloading model/runtime files is fine and must be documented in `docs/AI-MODELS.md`.
- AI models must be MIT/Apache-2.0 (commercial use) – no non-commercial or AGPL weights.
- Every user-facing string goes through the i18n dictionaries (en + zh at minimum).
- Conventional commits (`feat:`, `fix:`, `docs:`…), small focused PRs.
- Be kind – see [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
