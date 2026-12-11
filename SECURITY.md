# Security Policy

PicToolkit processes images entirely in the browser; user files are never uploaded. The only network requests are for the site itself and, for AI background removal, model files and the ONNX Runtime (see [docs/AI-MODELS.md](docs/AI-MODELS.md)).

## Reporting a vulnerability

Please **do not open a public issue**. Use GitHub's private reporting instead: **Security → Report a vulnerability** on this repository ([direct link](https://github.com/honkinglin/pic-toolkit/security/advisories/new)).

Include steps to reproduce and the affected page or file. You should get a reply within 7 days. Anything that sends user images off the device, or runs untrusted code from a crafted image, is treated as high severity.

## Supported versions

Only the latest release (the deployed site and the `main` branch) receives fixes.
