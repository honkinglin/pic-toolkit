# PicToolkit

**免费、开源、隐私优先的图片工具箱，所有处理都在浏览器本地完成。**

[![CI](https://github.com/honkinglin/pic-toolkit/actions/workflows/ci.yml/badge.svg)](https://github.com/honkinglin/pic-toolkit/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**[在线使用 → pic-toolkit-self.vercel.app](https://pic-toolkit-self.vercel.app/zh)** · [English](README.md) · 简体中文

不用再到处找付费、不靠谱的在线转换站：拖入图片即可使用，无需上传、注册，也没有水印。

## 已有工具
- ✅ 图片格式转换（PNG / JPG / WebP / AVIF / ICO）
- ✅ 图片压缩（按质量，或压到指定大小，如 200 KB 以内）
- ✅ 所有工具都能直接打开 iPhone 的 HEIC 照片
- ✅ 图片尺寸调整
- ✅ Favicon / PWA / iOS / Android 图标一键生成（ZIP、HTML 片段、manifest）
- ✅ 位图转 SVG（彩色 / 黑白描摹）
- ✅ 裁剪与旋转（比例预设、圆形裁剪、翻转）
- ✅ AI 抠图（本地运行，模型只需下载一次）
- ✅ 图片拼接（长图、横排、宫格）
- ✅ 添加水印（文字或 Logo、平铺、批量）
- ✅ 图片转 PDF
- ✅ Chrome 插件：右键任意网页图片另存为 PNG/JPG/WebP，内置离线转换器（见 [EXTENSION](docs/EXTENSION.md)）
- ✅ PDF 转图片（PNG/JPG/WebP，可选页面和分辨率，支持加密 PDF）
- 📝 更多规划中……详见 [ROADMAP](docs/ROADMAP.md)

## 快速开始
```bash
pnpm install
pnpm dev     # http://localhost:4321
pnpm test
pnpm build
```

## 参与贡献
欢迎提交翻译、新工具和 Bug 反馈，详见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 许可证
[MIT](LICENSE)
