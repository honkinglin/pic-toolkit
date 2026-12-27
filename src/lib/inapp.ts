/**
 * Browsers built into chat apps. Saving files and using the camera often fail there without any message,
 * so the page suggests the phone's own browser (the bar in Base.astro).
 */
export type InApp = 'wechat' | 'qq';

/** WeChat (WeCom included) and QQ chats. QQ Browser is a full browser of its own and doesn't count. */
export function inAppBrowser(ua: string): InApp | null {
  if (/MicroMessenger\//i.test(ua)) return 'wechat';
  return /(^|\s)QQ\/\d/.test(ua) ? 'qq' : null;
}

const BLOCKED = 'pt:blocked';
/** Something that such a browser may have blocked was just tried: show the bar again if it was closed. */
export const mayBeBlocked = () => { dispatchEvent(new Event(BLOCKED)); };
export const onMayBeBlocked = (f: () => void) => addEventListener(BLOCKED, f);

/** Address to copy: without the tracking parameters that chat apps add to shared links. */
export const cleanUrl = (l: Pick<Location, 'origin' | 'pathname'>) => l.origin + l.pathname;
