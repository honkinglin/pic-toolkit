# PicToolkit

**免费、开源、隐私优先的图片工具箱，所有处理都在浏览器本地完成。**

[![CI](https://github.com/honkinglin/pic-toolkit/actions/workflows/ci.yml/badge.svg)](https://github.com/honkinglin/pic-toolkit/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**[在线使用 → pic-toolkit-self.vercel.app](https://pic-toolkit-self.vercel.app/zh)** · [English](README.md) · 简体中文

不用再到处找付费、不靠谱的在线转换站：拖入图片即可使用，无需上传、注册，也没有水印。

## 已有工具
- ✅ 图片格式转换（PNG / JPG / WebP / AVIF / ICO）
- ✅ 图片压缩（按质量，或压到指定大小，如 200 KB 以内；可自动选最合适的格式）
- ✅ 所有工具都能直接打开 iPhone 的 HEIC 照片
- ✅ 图片尺寸调整
- ✅ Favicon / PWA / iOS / Android 图标一键生成（ZIP、HTML 片段、manifest）
- ✅ 网站响应式图片（多种宽度的 AVIF + WebP、`<picture>` 代码、ZIP）
- ✅ 位图转 SVG（彩色 / 黑白描摹）
- ✅ SVG 压缩优化（[svgtidy](https://github.com/honkinglin/svgtidy)）：对比前后、调精度、自适应尺寸、粘贴代码；SVG 转 PNG/JPG/WebP 可选 512–4096 像素
- ✅ 裁剪与旋转（比例预设、圆形裁剪、翻转）
- ✅ AI 抠图（本地运行，模型只需下载一次）
- ✅ AI 高清放大：2 倍保真 / 4 倍增强（Swin2SR，WebGPU 加速），左右拖动对比效果
- ✅ AI 消除笔：涂抹照片里的路人、杂物、水印，AI 自动补全背景，保持原图分辨率（MI-GAN，在浏览器里运行）
- ✅ 证件照：摄像头拍摄或上传，一寸/二寸/护照签证等规格，网上报名电子版（按像素和 KB 限制导出），换底色，自动构图，5/6/7 寸相纸或 A4 排版打印（可混排两种尺寸，JPG 或 PDF）
- ✅ 图片对比：拖动滑块看前后差别，最大放大到 400%，差异图标出不同的地方，显示文件大小变化；格式转换、压缩、尺寸调整、位图转 SVG 的结果也能直接对比
- ✅ 图片拼接（长图、横排、宫格）
- ✅ 调色与滤镜：11 种滤镜，可调明暗、对比度、色温、暗角等，支持一组照片统一调色
- ✅ 模板拼图：最多 20 张照片，多种版式，可拖动分隔线、调整每张照片的位置和大小
- ✅ 长截图拼接：自动去掉重叠、排好顺序，也能拼电影字幕
- ✅ 添加水印（文字或 Logo、平铺、批量）
- ✅ 图片取色：放大镜取任意像素颜色、提取主色调，HEX/RGB/HSL，导出 CSS 变量和色卡
- ✅ 格式转换专页：`/zh/heic-to-jpg`、`/zh/png-to-webp`、`/zh/png-to-svg` 等 33 个，中英文各一套
- ✅ 可离线使用、可安装为应用（PWA）：所有工具都能断网使用，AI 工具在模型下载过一次之后也可以
- ✅ 图片 Base64 互转：转成 Data URI、HTML、CSS、Markdown 代码，或把 Base64 还原成图片
- ✅ GIF 与动态 WebP：互相转换、多张图片做成动图、拆成单帧 PNG、压缩（缩小尺寸、降低颜色数或质量、抽帧）
- ✅ 视频转 GIF 或动态 WebP：支持 MP4、WebM、MOV，可选片段、帧率、尺寸、速度和颜色数
- ✅ 截图美化：渐变背景、圆角、阴影、Mac 窗口或浏览器边框，常用社交平台比例，可直接复制图片
- ✅ 照片隐私清理：查看并清除拍摄地点、相机、机主、缩略图等信息（无损、批量，支持 HEIC）
- ✅ 图片标注：箭头、方框、椭圆、文字、自动编号的序号、荧光笔和画笔，画完还能移动和修改，可撤销重做，一键复制图片
- ✅ 图片打码：马赛克、模糊、涂黑，遮住人脸、姓名、号码；一键识别人脸自动打码
- ✅ 图片转文字（OCR）：识别中英文，图上标出文字框，一键复制或保存 TXT，可合并成段落（PaddleOCR，在浏览器里运行）
- ✅ 文档扫描：手机拍的合同、发票自动识别纸张、拉正、去阴影、黑白效果，多页合成 PDF
- ✅ 九宫格切图：九宫格等宫格、长图分段，手机上可直接存到相册
- ✅ 图片转 PDF
- ✅ PDF 转图片（PNG/JPG/WebP，可选页面和分辨率，支持加密 PDF）
- 📝 更多规划中……详见 [ROADMAP](docs/ROADMAP.md)

## 快速开始
```bash
pnpm install
pnpm dev     # http://localhost:4321
pnpm test
pnpm build
pnpm test:e2e   # 在构建结果上逐个工具做浏览器冒烟测试（使用本机的 Chrome，以及 Safari 的内核 WebKit：先运行一次 `pnpm exec playwright install webkit`，或加 `--project=chrome` 跳过）
```

## 参与贡献
欢迎提交翻译、新工具和 Bug 反馈，详见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 许可证
[MIT](LICENSE)
