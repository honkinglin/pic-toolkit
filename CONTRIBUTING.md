# Contributing

Thanks for helping! 谢谢参与！

## Setup
```bash
pnpm install
pnpm dev
pnpm test && pnpm typecheck && pnpm build   # must pass before a PR
```

## Ways to contribute
- **Translate** – copy `apps/web/src/i18n/en.json` to `<locale>.json`, register it in `i18n/index.ts` and add a `pages/<locale>/` folder.
- **Add a tool** – see "Adding a tool" in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Pure logic goes to `packages/core` with tests.
- **Fix bugs / improve docs.**

## Rules
- Privacy: no network calls with user images, ever. Downloading model/runtime files is fine and must be documented in `docs/AI-MODELS.md`.
- AI models must be MIT/Apache-2.0 (commercial use) – no non-commercial or AGPL weights.
- Every user-facing string goes through the i18n dictionaries (en + zh at minimum).
- Conventional commits (`feat:`, `fix:`, `docs:`…), small focused PRs.
- Be kind – see [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
