import en from '../../web/src/i18n/en.json';
import zh from '../../web/src/i18n/zh.json';
import type { Dict, Locale } from '../../web/src/i18n';

export type SaveFormat = 'png' | 'jpeg' | 'webp';
export const SAVE_FORMATS: [SaveFormat, string][] = [['png', 'PNG'], ['jpeg', 'JPG'], ['webp', 'WebP']];

/** The website, for tools the extension doesn't bundle. Set VITE_SITE_URL at build time for forks. */
export const SITE_URL = (import.meta.env.VITE_SITE_URL as string | undefined) || 'https://pic-toolkit-self.vercel.app';

// Same locale Chrome picked for _locales/ messages, so both string sources always agree.
export const locale: Locale = chrome.i18n.getMessage('@@ui_locale').toLowerCase().startsWith('zh') ? 'zh' : 'en';
export const dict: Dict = locale === 'zh' ? zh : en;
export const t = (key: string, subs?: string | string[]) => chrome.i18n.getMessage(key, subs) || key;

export const ALL_SITES: chrome.permissions.Permissions = { origins: ['<all_urls>'] };

export function applyTheme() {
  const mq = matchMedia('(prefers-color-scheme: dark)');
  const set = () => { document.documentElement.dataset.theme = mq.matches ? 'dark' : 'light'; };
  set();
  mq.addEventListener('change', set);
  document.documentElement.lang = locale === 'zh' ? 'zh-CN' : 'en';
}

/** Messages between the service worker, the offscreen document and extension pages. */
export type Msg =
  | { target: 'offscreen'; type: 'convert'; src: string; format: SaveFormat }
  | { target: 'background'; type: 'save'; src: string; format: SaveFormat; pageUrl?: string };
export type ConvertReply = { ok: true; url: string; ext: string } | { ok: false; reason: 'fetch' | 'decode'; message: string };

export { baseName } from './names';
