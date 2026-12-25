/**
 * "A to B" landing pages (/png-to-webp, /zh/heic-to-jpg, …): one per format pair the site can convert,
 * with copy built from what is actually true of the two formats and of our converter, so each page
 * answers the questions people search for that pair.
 */
import type { Locale } from './index';

export type VideoFormat = 'mp4' | 'mov' | 'webm';
export type SrcFormat = 'png' | 'jpg' | 'webp' | 'avif' | 'heic' | 'gif' | 'svg' | VideoFormat;
export type DstFormat = 'png' | 'jpg' | 'webp' | 'avif' | 'ico' | 'svg' | 'gif';
/** The converter's own names for the targets. */
export const OUTPUT_OF: Record<Exclude<DstFormat, 'svg'>, 'png' | 'jpeg' | 'webp' | 'avif' | 'gif' | 'ico'> = { png: 'png', jpg: 'jpeg', webp: 'webp', avif: 'avif', gif: 'gif', ico: 'ico' };
const VIDEOS: VideoFormat[] = ['mp4', 'mov', 'webm'];
export const isVideo = (f: SrcFormat): f is VideoFormat => (VIDEOS as SrcFormat[]).includes(f);

export interface Pair { slug: string; from: SrcFormat; to: DstFormat }

const SOURCES: SrcFormat[] = ['png', 'jpg', 'webp', 'avif', 'heic', 'gif', 'svg'];
const TARGETS: Exclude<DstFormat, 'svg' | 'gif'>[] = ['jpg', 'png', 'webp', 'avif', 'ico'];
/** Raster to SVG goes through the vectorizer, which makes sense for these. */
const TO_SVG: SrcFormat[] = ['png', 'jpg'];

export const PAIRS: Pair[] = [
  ...SOURCES.flatMap((from) => TARGETS.filter((to) => to !== from).map((to) => ({ slug: `${from}-to-${to}`, from, to }))),
  ...TO_SVG.map((from) => ({ slug: `${from}-to-svg`, from, to: 'svg' as const })),
  // Animated WebP back to GIF, for places that only take GIFs.
  { slug: 'webp-to-gif', from: 'webp', to: 'gif' },
  // Video clips to GIF or WebP, through the video tool.
  ...VIDEOS.map((from) => ({ slug: `${from}-to-gif`, from, to: 'gif' as const })),
  { slug: 'mp4-to-webp', from: 'mp4', to: 'webp' },
];
export const PAIR_SLUGS = PAIRS.map((p) => p.slug);
export const pairOf = (slug: string) => PAIRS.find((p) => p.slug === slug);
/** The tool a pair's page runs. */
export const toolOf = (p: Pair) => (isVideo(p.from) ? 'video-to-gif' : p.to === 'svg' ? 'vectorize' : 'convert') as 'video-to-gif' | 'vectorize' | 'convert';

/** The pairs people look for most, shown first in link lists. */
export const POPULAR = ['heic-to-jpg', 'mp4-to-gif', 'png-to-jpg', 'jpg-to-png', 'webp-to-jpg', 'png-to-webp', 'jpg-to-webp', 'webp-to-png', 'png-to-ico', 'avif-to-jpg', 'svg-to-png', 'png-to-svg', 'gif-to-webp', 'webp-to-gif', 'gif-to-png'];

type Fmt = SrcFormat | DstFormat;
interface Facts {
  label: string;
  full: Record<Locale, string>;
  /** One-sentence description. */
  what: Record<Locale, string>;
  transparency: boolean;
  animation: boolean;
  /** lossy / lossless / both / vector */
  compression: 'lossy' | 'lossless' | 'both' | 'vector' | 'container';
  best: Record<Locale, string>;
  support: Record<Locale, string>;
}

const F: Record<Fmt, Facts> = {
  png: {
    label: 'PNG', transparency: true, animation: false, compression: 'lossless',
    full: { en: 'Portable Network Graphics', zh: '便携式网络图形' },
    what: { en: 'PNG stores every pixel exactly (lossless) and supports transparency, which makes it the usual format for screenshots, logos and graphics with text or sharp edges.', zh: 'PNG 无损保存每个像素，并支持透明背景，常用于截图、Logo 和带文字、线条的图形。' },
    best: { en: 'screenshots, logos, graphics, anything with transparency', zh: '截图、Logo、图形、需要透明背景的图片' },
    support: { en: 'everywhere', zh: '所有设备和软件' },
  },
  jpg: {
    label: 'JPG', transparency: false, animation: false, compression: 'lossy',
    full: { en: 'JPEG (Joint Photographic Experts Group)', zh: 'JPEG（联合图像专家组格式）' },
    what: { en: 'JPG (JPEG) is the most widely supported photo format: lossy compression keeps photos small, but it has no transparency and blurs sharp text a little.', zh: 'JPG（JPEG）是兼容性最好的照片格式：有损压缩让照片体积小，但不支持透明，文字和细线边缘会有些模糊。' },
    best: { en: 'photos, sharing, uploads that require JPG', zh: '照片、分享、只接受 JPG 的上传' },
    support: { en: 'everywhere', zh: '所有设备和软件' },
  },
  webp: {
    label: 'WebP', transparency: true, animation: true, compression: 'both',
    full: { en: 'WebP (by Google)', zh: 'WebP（Google 推出）' },
    what: { en: 'WebP is a web format by Google: typically 25–35% smaller than JPG at the same quality, with transparency and animation, but some older apps and editors still can’t open it.', zh: 'WebP 是 Google 推出的网页图片格式：同等画质下通常比 JPG 小 25%–35%，支持透明和动图，但一些旧软件和编辑器打不开。' },
    best: { en: 'websites, smaller files', zh: '网站图片、需要更小体积的场景' },
    support: { en: 'all modern browsers (Safari 14+); not every desktop app', zh: '所有现代浏览器（Safari 14 起），部分桌面软件不支持' },
  },
  avif: {
    label: 'AVIF', transparency: true, animation: true, compression: 'both',
    full: { en: 'AV1 Image File Format', zh: 'AV1 图像格式' },
    what: { en: 'AVIF is the newest web format, based on the AV1 video codec: often about half the size of a JPG at similar quality, with transparency and HDR, but slower to create and still unsupported by many apps.', zh: 'AVIF 是最新的网页图片格式，基于 AV1 视频编码：同等画质下体积常常只有 JPG 的一半左右，支持透明和 HDR，但编码较慢，很多软件还不支持。' },
    best: { en: 'websites where every kilobyte counts', zh: '对体积要求很高的网站图片' },
    support: { en: 'modern browsers (Chrome 85+, Firefox 93+, Safari 16+); few desktop apps', zh: '现代浏览器（Chrome 85、Firefox 93、Safari 16 起），桌面软件支持较少' },
  },
  heic: {
    label: 'HEIC', transparency: false, animation: false, compression: 'lossy',
    full: { en: 'High Efficiency Image Container (HEIF)', zh: '高效图像格式（HEIF）' },
    what: { en: 'HEIC is the format iPhones save photos in (since iOS 11): about half the size of a JPG, but Windows, Android, most websites and many apps can’t open it.', zh: 'HEIC 是 iPhone 拍照默认保存的格式（iOS 11 起）：体积约为 JPG 的一半，但 Windows、安卓、大多数网站和很多软件都打不开。' },
    best: { en: 'storing photos on Apple devices', zh: '在苹果设备上存储照片' },
    support: { en: 'Apple devices; poor elsewhere', zh: '苹果设备，其他平台支持差' },
  },
  gif: {
    label: 'GIF', transparency: true, animation: true, compression: 'lossless',
    full: { en: 'Graphics Interchange Format', zh: '图形交换格式' },
    what: { en: 'GIF is the old animation format: at most 256 colours per frame and on/off transparency, so photos look banded and files get big.', zh: 'GIF 是老牌动图格式：每帧最多 256 种颜色，透明只有“全透明/不透明”两种，所以照片会有色带，文件也偏大。' },
    best: { en: 'short simple animations', zh: '简短、颜色少的动图' },
    support: { en: 'everywhere', zh: '所有设备和软件' },
  },
  svg: {
    label: 'SVG', transparency: true, animation: true, compression: 'vector',
    full: { en: 'Scalable Vector Graphics', zh: '可缩放矢量图形' },
    what: { en: 'SVG describes shapes instead of pixels, so it stays sharp at any size; it is ideal for logos and icons, but not for photos.', zh: 'SVG 用形状而不是像素描述图像，放到多大都清晰，适合 Logo 和图标，不适合照片。' },
    best: { en: 'logos, icons, illustrations', zh: 'Logo、图标、插画' },
    support: { en: 'all browsers and design tools; not most photo apps', zh: '所有浏览器和设计软件，大多数看图软件不支持' },
  },
  mp4: {
    label: 'MP4', transparency: false, animation: true, compression: 'lossy',
    full: { en: 'MPEG-4 Part 14 video', zh: 'MPEG-4 视频' },
    what: { en: 'MP4 is the most common video format (usually H.264 video with AAC sound): phones, cameras, screen recorders and most websites use it.', zh: 'MP4 是最常见的视频格式（通常是 H.264 画面 + AAC 声音），手机、相机、录屏软件和大多数网站都用它。' },
    best: { en: 'video with sound, anything longer than a few seconds', zh: '带声音的视频、超过几秒的片段' },
    support: { en: 'everywhere', zh: '所有设备和软件' },
  },
  mov: {
    label: 'MOV', transparency: false, animation: true, compression: 'lossy',
    full: { en: 'QuickTime movie', zh: 'QuickTime 影片' },
    what: { en: 'MOV is Apple’s video format: iPhones record MOV, usually in HEVC (H.265), which keeps files small but which not every browser or PC can play.', zh: 'MOV 是苹果的视频格式：iPhone 录的视频就是 MOV，通常是 HEVC（H.265）编码，文件小，但不是所有浏览器和电脑都能播放。' },
    best: { en: 'recording and editing on Apple devices', zh: '在苹果设备上录制和剪辑' },
    support: { en: 'Apple devices; elsewhere depends on the codec (HEVC needs hardware support)', zh: '苹果设备；其他平台取决于编码（HEVC 需要硬件支持）' },
  },
  webm: {
    label: 'WebM', transparency: true, animation: true, compression: 'lossy',
    full: { en: 'WebM video (VP8/VP9/AV1)', zh: 'WebM 视频（VP8/VP9/AV1）' },
    what: { en: 'WebM is an open web video format (VP8, VP9 or AV1): browser screen recorders, many web apps and some download tools save WebM.', zh: 'WebM 是开放的网页视频格式（VP8、VP9 或 AV1）：浏览器录屏、很多网页应用和下载工具保存的都是 WebM。' },
    best: { en: 'video on the web, screen recordings', zh: '网页视频、录屏' },
    support: { en: 'Chrome, Edge, Firefox, Safari 14.1+; few desktop players', zh: 'Chrome、Edge、Firefox、Safari 14.1 起；桌面播放器支持较少' },
  },
  ico: {
    label: 'ICO', transparency: true, animation: false, compression: 'container',
    full: { en: 'Windows icon', zh: 'Windows 图标' },
    what: { en: 'ICO is the icon format used for website favicons and Windows: one file holds the same picture at several sizes.', zh: 'ICO 是网站 favicon 和 Windows 使用的图标格式：一个文件里包含同一图标的多个尺寸。' },
    best: { en: 'favicons, Windows icons', zh: '网站 favicon、Windows 图标' },
    support: { en: 'all browsers (as favicon), Windows', zh: '所有浏览器（作为 favicon）、Windows' },
  },
};

export const formatLabel = (f: Fmt) => F[f].label;

const L = {
  en: {
    title: (a: string, b: string) => `${a} to ${b} Converter – Free, Private, No Upload`,
    h1: (a: string, b: string) => `${a} to ${b}`,
    yes: 'Yes', no: 'No',
    comp: { lossy: 'Lossy', lossless: 'Lossless', both: 'Lossy or lossless', vector: 'Vector (no pixels)', container: 'Holds several PNG/BMP sizes' },
    rows: { full: 'Full name', transparency: 'Transparency', animation: 'Animation', compression: 'Compression', best: 'Best for', support: 'Opens in', sound: 'Sound', colors: 'Colours per frame' },
    millions: 'Millions',
    how: (a: string, b: string) => `How to convert ${a} to ${b}`,
    vs: (a: string, b: string) => `${a} vs ${b}`,
    faq: 'Questions',
    more: 'More conversions',
    all: 'All format conversions',
  },
  zh: {
    title: (a: string, b: string) => `${a} 转 ${b} - 免费在线转换，不上传`,
    h1: (a: string, b: string) => `${a} 转 ${b}`,
    yes: '支持', no: '不支持',
    comp: { lossy: '有损', lossless: '无损', both: '有损或无损', vector: '矢量（没有像素）', container: '内含多个尺寸的图像' },
    rows: { full: '全称', transparency: '透明背景', animation: '动图', compression: '压缩方式', best: '适合', support: '兼容性', sound: '声音', colors: '每帧颜色数' },
    millions: '数百万',
    how: (a: string, b: string) => `如何把 ${a} 转成 ${b}`,
    vs: (a: string, b: string) => `${a} 和 ${b} 的区别`,
    faq: '常见问题',
    more: '更多格式转换',
    all: '全部格式转换',
  },
};
export const pairUi = (l: Locale) => L[l];

export interface PairCopy {
  title: string; h1: string; desc: string; lead: string;
  steps: string[];
  table: { label: string; a: string; b: string }[];
  notes: string[];
  faq: { q: string; a: string }[];
}

/** The words of a video → GIF or WebP page: steps, what to expect and questions differ from image pairs. */
function videoCopy(p: Pair, l: Locale): Pick<PairCopy, 'steps' | 'notes' | 'faq' | 'lead' | 'desc'> {
  const A = F[p.from].label, B = F[p.to].label, webp = p.to === 'webp', en = l === 'en';
  const steps = en
    ? [`Drop your ${A} into the box above, or click to choose it.`, `Drag Start and End to the part you want, then pick the frame rate, size, speed and ${webp ? 'quality' : 'number of colours'}; the frame count and length are shown before you start.`, `Click Make ${B}, check it, and download it.`]
    : [`把 ${A} 拖进上方方框，或点击选择。`, `拖动「开始」和「结束」选出想要的片段，再选帧率、尺寸、速度和${webp ? '质量' : '颜色数'}；生成前就能看到帧数和时长。`, `点「生成 ${B}」，确认效果后下载。`];
  const notes = [
    webp ? (en
      ? 'An animated WebP has no sound, but keeps the video’s full range of colours, so it looks better than a GIF. It plays in every modern browser; some chat apps and older programs only show GIFs, so switch the format to GIF for those.'
      : '动态 WebP 没有声音，但能保留视频丰富的颜色，画面比 GIF 好。所有现代浏览器都能播放；有些聊天软件和旧程序只认 GIF，这时把格式切换成 GIF 即可。')
      : en
      ? 'GIFs have no sound and at most 256 colours per frame, so smooth gradients can look banded, and a GIF is often several times bigger than the video it came from. Short clips, 10 fps and 320–480 px keep it small enough to share.'
      : 'GIF 没有声音，每帧最多 256 种颜色，平滑的渐变可能出现色带；同样的画面，GIF 往往比原视频大好几倍。片段短一点、10 fps、320–480 像素，就能小到方便分享。',
    ...(p.from === 'mov' ? [en
      ? 'iPhone videos are MOV in HEVC. Safari plays them, and so do Chrome and Edge on Macs and on Windows PCs with HEVC hardware support; if your browser can’t open one, try Safari, or set the iPhone to Settings → Camera → Formats → Most Compatible to record H.264 from now on.'
      : 'iPhone 录的是 HEVC 编码的 MOV。Safari 能打开，Mac 上以及有 HEVC 硬件支持的 Windows 电脑上的 Chrome、Edge 也能打开；如果你的浏览器打不开，可以换 Safari，或在 iPhone「设置 → 相机 → 格式」里选「兼容性最佳」，以后录成 H.264。'] : []),
    ...(p.from === 'webm' ? [en
      ? 'Screen recordings made in the browser often don’t store their length; it is found automatically when the video is opened.'
      : '浏览器录屏得到的 WebM 往往没有记录时长，打开时会自动识别出来。'] : []),
  ];
  const faq = en
    ? [
      { q: `Is my ${A} uploaded?`, a: `No. The video is played and turned into a ${B} in your browser, on your own device; nothing is sent anywhere.` },
      { q: `How long can the ${B} be?`, a: 'It depends on the size and frame rate: at 480 px and 10 fps, a 16:9 clip can be about 45 seconds. If a clip is too long for the settings, the tool says how many seconds fit. For sharing, a few seconds is usually best.' },
      webp ? { q: 'Why WebP instead of GIF?', a: 'A GIF frame holds at most 256 colours, so video looks banded in it. WebP has no such limit and compresses video frames much better, so the file is usually far smaller for the same picture.' }
        : { q: 'Why is the GIF bigger than the video?', a: `GIF compresses each frame on its own, while ${A} only stores what changes between frames. Lower the frame rate, size or colours, or shorten the clip, to make the GIF smaller.` },
      { q: 'Can I speed it up or slow it down?', a: `Yes: 0.5×, 1×, 1.5× or 2×. A faster ${B} also covers more of the video with the same number of frames.` },
    ]
    : [
      { q: `我的 ${A} 会上传吗？`, a: `不会。视频在你的浏览器里、在你自己的设备上播放并做成 ${B}，不会发送到任何地方。` },
      { q: `${B} 最长可以多长？`, a: '取决于尺寸和帧率：480 像素、10 fps 时，16:9 的视频大约能做 45 秒。如果片段超出当前设置的上限，工具会提示最多能做多少秒。用来分享的话，几秒钟通常最合适。' },
      webp ? { q: '为什么用 WebP 而不是 GIF？', a: 'GIF 每帧最多 256 种颜色，视频画面容易出现色带。WebP 没有这个限制，压缩视频画面的效率也高得多，同样的画面文件通常小很多。' }
        : { q: '为什么 GIF 比视频还大？', a: `GIF 每一帧单独压缩，而 ${A} 只记录帧与帧之间的变化。降低帧率、尺寸或颜色数，或者缩短片段，都能让 GIF 变小。` },
      { q: '可以加速或放慢吗？', a: '可以：0.5×、1×、1.5×、2×。加速后，同样的帧数能覆盖更长的视频。' },
    ];
  const lead = en
    ? `Turn ${A} into an animated ${B} right in your browser: free, no sign-up, no upload. ${F[p.from].what.en}`
    : `在浏览器里直接把 ${A} 做成 ${B} 动图：免费、无需注册、不上传。${F[p.from].what.zh}`;
  const desc = en
    ? `Free ${A} to ${B} converter that runs in your browser: no upload. Pick the part of the video, frame rate, size and speed.`
    : `免费的 ${A} 转 ${B} 工具，在浏览器里完成，不上传。可选视频片段、帧率、尺寸和速度。`;
  return { steps, notes, faq, lead, desc };
}

/** All the words of one pair page. */
export function pairCopy(p: Pair, l: Locale): PairCopy {
  const a = F[p.from], b = F[p.to], A = a.label, B = b.label, u = L[l], en = l === 'en';
  if (isVideo(p.from)) {
    const v = videoCopy(p, l), yn = (x: boolean) => (x ? u.yes : u.no);
    const table = [
      { label: u.rows.full, a: a.full[l], b: b.full[l] },
      { label: u.rows.sound, a: u.yes, b: u.no },
      { label: u.rows.colors, a: u.millions, b: p.to === 'gif' ? '256' : u.millions },
      { label: u.rows.transparency, a: yn(a.transparency), b: yn(b.transparency) },
      { label: u.rows.best, a: a.best[l], b: b.best[l] },
      { label: u.rows.support, a: a.support[l], b: b.support[l] },
    ];
    return { title: u.title(A, B), h1: u.h1(A, B), ...v, table }; // v.notes already says what the target can't do
  }
  const vector = p.to === 'svg';
  /** Animations are written as WebP or GIF; everything else gets the first frame. */
  const moves = a.animation && p.from !== 'svg' && p.from !== 'avif' && (p.to === 'webp' || p.to === 'gif');
  const lossyTarget = b.compression === 'lossy' || b.compression === 'both';
  const notes: string[] = [];
  const faq: { q: string; a: string }[] = [];

  // What changes, honestly, for this pair.
  if (a.transparency && !b.transparency) notes.push(en
    ? `${B} has no transparency: transparent areas of your ${A} become white.`
    : `${B} 不支持透明：${A} 里透明的部分会变成白色。`);
  if (moves) notes.push(en
    ? `Animated ${A} files stay animated: every frame, its timing and the number of repeats are kept.`
    : `动态的 ${A} 转换后仍是动图：每一帧、播放速度和循环次数都会保留。`);
  else if (a.animation && p.from !== 'svg') notes.push(en
    ? `This page makes still ${B} pictures, so an animated ${A} gives its first frame. To keep the animation, choose WebP or GIF as the format; to get every frame as a PNG, use the GIF tool.`
    : `这里转出的 ${B} 是静态图，动态的 ${A} 只会转出第一帧。想保留动画，请把格式选成 WebP 或 GIF；想导出每一帧，请用 GIF 工具。`);
  if (p.to === 'gif') notes.push(en
    ? 'A GIF frame has at most 256 colours and pixels are either solid or fully transparent, so gradients and soft edges can look rougher, and the file is often bigger than the WebP. Convert to GIF when a site or app doesn’t accept WebP.'
    : 'GIF 每帧最多 256 种颜色，像素只能完全不透明或完全透明，所以渐变和柔和的边缘会粗糙一些，文件也往往比 WebP 大。适合对方网站或软件不支持 WebP 的情况。');
  if (p.from === 'heic') notes.push(en
    ? 'The photo is turned the right way up, and location, camera and date details are not copied into the new file.'
    : '照片会自动转正，拍摄地点、相机型号、拍摄时间等信息不会带到新文件里。');
  if (p.from === 'svg') notes.push(en
    ? `Choose how big the ${B} should be: the SVG is drawn at 512, 1024 (default), 2048 or 4096 pixels on its longer side, so it is sharp at any of them. To make the SVG file itself smaller instead, use the SVG optimizer.`
    : `可以选择 ${B} 的尺寸：SVG 会按长边 512、1024（默认）、2048 或 4096 像素绘制，每种尺寸都清晰。如果想让 SVG 文件本身变小，请用 SVG 压缩优化工具。`);
  if (p.to === 'ico') notes.push(en
    ? 'The ICO contains 16, 24, 32, 48, 64, 128 and 256 pixel versions, so it looks sharp as a browser tab icon, on the desktop and in Windows. For a full favicon set (apple-touch-icon, Android, manifest), use the icon generator.'
    : 'ICO 文件内含 16、24、32、48、64、128、256 像素七个尺寸，在浏览器标签、桌面和 Windows 里都清晰。如果需要整套网站图标（apple-touch-icon、安卓、manifest），请用图标生成工具。');
  if (vector) notes.push(en
    ? `Converting ${A} to SVG traces the image into shapes (vectorizing). It works best on logos, icons and drawings with clear edges and few colours; photos turn into many small shapes.`
    : `${A} 转 SVG 是把图像描摹成矢量形状。适合边缘清晰、颜色不多的 Logo、图标和线稿；照片会变成大量碎小的色块。`);
  if (p.to === 'avif') notes.push(en
    ? 'AVIF takes longer to create than other formats: a few seconds per photo is normal.'
    : 'AVIF 编码比其他格式慢，每张照片需要几秒属于正常。');
  if (p.from !== 'jpg' && p.to === 'jpg' && !notes.length) notes.push(en ? 'JPG opens everywhere, which is why it is the safe choice for sharing and for uploads that only accept JPG.' : 'JPG 在任何地方都能打开，分享图片或上传只接受 JPG 的网站时最稳妥。');
  if ((p.to === 'webp' || p.to === 'avif') && (p.from === 'jpg' || p.from === 'png')) notes.push(en
    ? `Switching ${A} images on a website to ${B} usually makes pages load faster: check the size of each file before and after in the list.`
    : `网站上的 ${A} 图片换成 ${B}，通常能让页面加载更快：列表里会显示每个文件转换前后的大小。`);

  const steps = vector
    ? (en
      ? [`Drop your ${A} into the box above (or click to choose it, or paste it).`, 'Pick colour or black-and-white mode and adjust the detail until the preview looks right.', 'Download the SVG.']
      : [`把 ${A} 拖进上方方框（也可以点击选择或直接粘贴）。`, '选择彩色或黑白模式，调整细节程度，直到预览满意。', '下载 SVG。'])
    : (en
      ? [`Drop one or more ${A} files into the box above, click to choose them, or paste.`, `${B} is already selected${lossyTarget ? '; adjust the quality if you like' : ''}.`, `Click Convert, then download each file or all of them as a ZIP.`]
      : [`把一个或多个 ${A} 文件拖进上方方框，也可以点击选择或直接粘贴。`, `已经选好 ${B}${lossyTarget ? '，需要的话可以调整质量' : ''}。`, '点“转换”，然后单独下载，或打包成 ZIP 一次下载。']);

  faq.push(en
    ? { q: `Are my ${A} files uploaded?`, a: 'No. The conversion runs in your browser on your own device; your images are never sent anywhere.' }
    : { q: `我的 ${A} 文件会上传吗？`, a: '不会。转换在你的浏览器里、在你自己的设备上完成，图片不会发送到任何地方。' });
  if (!vector) faq.push(en
    ? { q: `Will the ${B} lose quality?`, a: p.to === 'gif' ? 'Usually a little: each GIF frame holds at most 256 colours. Drawings and text look the same; photos and gradients can show bands.' : b.compression === 'lossless' || b.compression === 'container' ? `No: ${B} is lossless, every pixel is kept${a.compression === 'lossy' ? ` (the file may be bigger than the ${A})` : ''}.` : p.to === 'webp' ? 'Not if you tick Lossless: every pixel stays the same, which suits screenshots, icons and logos. Otherwise WebP is compressed with a small loss that is very hard to see at the default quality, and photos come out much smaller.' : `${B} is a lossy format. At the default quality the difference is very hard to see; raise the quality slider for even better results at a larger size.` }
    : { q: `转成 ${B} 会损失画质吗？`, a: p.to === 'gif' ? '通常会有一点：GIF 每帧最多 256 种颜色。图形和文字看不出区别，照片和渐变可能出现色带。' : b.compression === 'lossless' || b.compression === 'container' ? `不会：${B} 是无损格式，每个像素都会保留${a.compression === 'lossy' ? `（文件可能比原来的 ${A} 更大）` : ''}。` : p.to === 'webp' ? '勾选「无损」就不会：每个像素都保持不变，适合截图、图标和 Logo。不勾选时是有损压缩，默认质量下肉眼几乎看不出区别，照片会小很多。' : `${B} 是有损格式。默认质量下肉眼几乎看不出区别；把质量调高可以更清晰，文件也会更大。` });
  if (a.transparency && p.from !== 'svg') faq.push(en
    ? { q: 'Is transparency kept?', a: b.transparency ? `Yes, ${B} supports transparency, so transparent areas stay transparent.` : `No, ${B} can’t store transparency; transparent areas are filled with white.` }
    : { q: '透明背景会保留吗？', a: b.transparency ? `会，${B} 支持透明，透明部分保持透明。` : `不会，${B} 不支持透明，透明部分会填充为白色。` });
  if (!vector) faq.push(en
    ? { q: `Can I convert many ${A} files at once?`, a: 'Yes. Add as many as you like; they are converted in parallel and you can download them all as one ZIP.' }
    : { q: `可以一次转换多个 ${A} 吗？`, a: '可以。想加多少加多少，会同时转换，最后可以打包成一个 ZIP 下载。' });
  if (vector) faq.push(...(en
    ? [
      { q: `Can I turn a photo into an SVG?`, a: `You can, but the result is a stylised picture made of many flat shapes, and the file can be larger than the ${A}. Vectorizing shines on logos, icons, line art and scanned signatures.` },
      { q: 'Can I edit and scale the SVG?', a: 'Yes. It is made of ordinary paths, so it opens in Figma, Illustrator, Inkscape or any browser, scales to any size without blur, and each colour region can be recoloured.' },
    ]
    : [
      { q: '照片能转成 SVG 吗？', a: `可以，但结果是由许多色块组成的风格化图像，文件也可能比原来的 ${A} 更大。矢量化最适合 Logo、图标、线稿和扫描的签名。` },
      { q: '转出的 SVG 能编辑和放大吗？', a: '可以。它由普通路径组成，能在 Figma、Illustrator、Inkscape 或浏览器里打开，放大到任意尺寸都不会模糊，每块颜色也都能单独修改。' },
    ]));
  if (p.from === 'heic') faq.push(en
    ? { q: 'Why can’t I open HEIC photos?', a: 'HEIC is Apple’s format. Windows needs an extra codec for it, and most websites and Android apps don’t accept it, which is why converting to JPG is the usual fix. On iPhone you can also choose Settings → Camera → Formats → Most Compatible to shoot JPG from now on.' }
    : { q: '为什么打不开 HEIC 照片？', a: 'HEIC 是苹果的格式，Windows 需要额外安装解码器，大多数网站和安卓应用也不支持，所以通常转成 JPG 来解决。在 iPhone 上也可以到“设置 → 相机 → 格式”选择“兼容性最佳”，以后直接拍 JPG。' });
  if (p.to === 'webp' || p.to === 'avif') faq.push(en
    ? { q: `How much smaller is ${B}?`, a: `It depends on the picture. ${p.to === 'avif' ? 'AVIF is often around half the size of a JPG' : 'WebP is typically 25–35% smaller than JPG'} at similar quality; the list shows the exact size of every file before and after.` }
    : { q: `${B} 能小多少？`, a: `取决于图片内容。同等画质下，${p.to === 'avif' ? 'AVIF 常常只有 JPG 的一半左右' : 'WebP 通常比 JPG 小 25%–35%'}；列表里会显示每个文件转换前后的准确大小。` });

  const yn = (v: boolean) => (v ? u.yes : u.no);
  const table = [
    { label: u.rows.full, a: a.full[l], b: b.full[l] },
    { label: u.rows.transparency, a: yn(a.transparency), b: yn(b.transparency) },
    { label: u.rows.animation, a: yn(a.animation), b: yn(b.animation) },
    { label: u.rows.compression, a: u.comp[a.compression], b: u.comp[b.compression] },
    { label: u.rows.best, a: a.best[l], b: b.best[l] },
    { label: u.rows.support, a: a.support[l], b: b.support[l] },
  ];

  const lead = en
    ? `Convert ${A} to ${B} right in your browser: free, no sign-up, no upload${vector ? '' : ', many files at once'}. ${a.what.en}`
    : `在浏览器里直接把 ${A} 转成 ${B}：免费、无需注册、不上传${vector ? '' : '，支持批量'}。${a.what.zh}`;
  const desc = en
    ? `Free ${A} to ${B} converter that runs in your browser: no upload, no sign-up${vector ? '' : ', batch conversion'}. ${notes[0] ?? b.what.en}`
    : `免费的 ${A} 转 ${B} 工具，在浏览器里完成：不上传、无需注册${vector ? '' : '、支持批量'}。${notes[0] ?? b.what.zh}`;

  return { title: u.title(A, B), h1: u.h1(A, B), desc, lead, steps, table, notes: [b.what[l], ...notes], faq };
}
