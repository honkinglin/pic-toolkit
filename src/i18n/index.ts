import en from './en.json';
import zh from './zh.json';

export type Locale = 'en' | 'zh';
export type Dict = typeof en;
export const LOCALES: Locale[] = ['en', 'zh'];
const dicts: Record<Locale, Dict> = { en, zh };

export const getDict = (l: Locale): Dict => dicts[l];

export type Category = 'convert' | 'optimize' | 'create' | 'edit';

/** Tools that exist today. Each gets a page at /<id>. */
export const TOOL_IDS = ['convert', 'compress', 'resize', 'icons', 'vectorize', 'crop', 'bgremove', 'erase', 'upscale', 'merge', 'watermark', 'beautify', 'gif', 'color', 'base64', 'exif', 'redact', 'grid', 'scan', 'ocr', 'pdf', 'pdf-to-image', 'id-photo'] as const;
export type ToolId = (typeof TOOL_IDS)[number];

/** Roadmap tools shown as "Soon" cards. */
export const SOON_IDS = [] as const;
export type SoonId = (typeof SOON_IDS)[number];

export type AnyToolId = ToolId | SoonId;

export const TOOL_META: Record<AnyToolId, { cat: Category; tint: string }> = {
  convert: { cat: 'convert', tint: 'blue' },
  compress: { cat: 'optimize', tint: 'green' },
  resize: { cat: 'optimize', tint: 'amber' },
  icons: { cat: 'create', tint: 'violet' },
  vectorize: { cat: 'convert', tint: 'blue' },
  crop: { cat: 'edit', tint: 'amber' },
  bgremove: { cat: 'edit', tint: 'violet' },
  erase: { cat: 'edit', tint: 'rose' },
  upscale: { cat: 'edit', tint: 'blue' },
  merge: { cat: 'create', tint: 'green' },
  watermark: { cat: 'edit', tint: 'blue' },
  beautify: { cat: 'create', tint: 'violet' },
  gif: { cat: 'create', tint: 'amber' },
  color: { cat: 'edit', tint: 'rose' },
  base64: { cat: 'convert', tint: 'green' },
  exif: { cat: 'edit', tint: 'rose' },
  redact: { cat: 'edit', tint: 'amber' },
  grid: { cat: 'create', tint: 'green' },
  scan: { cat: 'convert', tint: 'blue' },
  ocr: { cat: 'convert', tint: 'violet' },
  pdf: { cat: 'convert', tint: 'rose' },
  'pdf-to-image': { cat: 'convert', tint: 'rose' },
  'id-photo': { cat: 'create', tint: 'violet' },
};

export const QUICK_PRESETS = [
  { label: ['PNG', 'WebP'], to: 'webp' },
  { label: ['JPG', 'PNG'], to: 'png' },
  { label: ['WebP', 'JPG'], to: 'jpeg' },
  { label: ['PNG', 'AVIF'], to: 'avif' },
  { label: ['PNG', 'ICO'], to: 'ico' },
] as const;

/** Build a locale-aware path. English is the default and has no prefix. */
export function href(locale: Locale, path = ''): string {
  const p = path.replace(/^\/+/, '');
  if (locale === 'en') return `/${p}`;
  return p ? `/zh/${p}` : '/zh'; // no trailing slashes anywhere (matches trailingSlash: 'never')
}
