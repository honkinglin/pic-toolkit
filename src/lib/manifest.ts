// Web app manifest, one per language (/manifest.webmanifest, /zh/manifest.webmanifest): installing from
// the Chinese pages gives a Chinese app that opens on /zh.
import { getDict, href, type Locale } from '../i18n';

export function manifest(locale: Locale): Response {
  const d = getDict(locale);
  const shortcuts = (['convert', 'compress', 'id-photo', 'bgremove'] as const).map((id) => ({
    name: d.tools[id].name, url: href(locale, id), icons: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
  }));
  const body = {
    id: href(locale) || '/',
    name: `${d.site.name} – ${d.site.tagline}`,
    short_name: d.site.name,
    description: d.site.desc,
    lang: locale === 'zh' ? 'zh-CN' : 'en',
    start_url: href(locale) || '/',
    scope: '/',
    display: 'standalone',
    background_color: '#f5f6f9',
    theme_color: '#3b5bff',
    categories: ['photo', 'productivity', 'utilities'],
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts,
  };
  return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/manifest+json' } });
}
