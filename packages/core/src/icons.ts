/** Icon pack presets. Pure data so they can be unit-tested and shared with the extension. */
export type IconPackId = 'favicon' | 'pwa' | 'ios' | 'android';

export interface IconSpec {
  name: string;
  size: number;
  /** Fraction of padding for maskable icons (safe zone). */
  padding?: number;
  /** Opaque background required (e.g. apple-touch-icon). */
  opaque?: boolean;
}

export const ICON_PACKS: Record<IconPackId, IconSpec[]> = {
  favicon: [
    { name: 'favicon-16x16.png', size: 16 },
    { name: 'favicon-32x32.png', size: 32 },
    { name: 'favicon-48x48.png', size: 48 },
    { name: 'apple-touch-icon.png', size: 180, opaque: true },
    { name: 'android-chrome-192x192.png', size: 192 },
    { name: 'android-chrome-512x512.png', size: 512 },
  ],
  pwa: [
    ...[72, 96, 128, 144, 152, 192, 384, 512].map((size) => ({ name: `icon-${size}x${size}.png`, size })),
    { name: 'maskable-192x192.png', size: 192, padding: 0.1, opaque: true },
    { name: 'maskable-512x512.png', size: 512, padding: 0.1, opaque: true },
  ],
  ios: [20, 29, 40, 58, 60, 76, 80, 87, 120, 152, 167, 180, 1024].map((size) => ({
    name: `AppIcon-${size}.png`,
    size,
    opaque: true,
  })),
  android: [48, 72, 96, 144, 192, 512].map((size) => ({ name: `ic_launcher-${size}.png`, size })),
};

export const ICO_SIZES = [16, 32, 48] as const;

export function faviconHtmlSnippet(): string {
  return [
    '<link rel="icon" href="/favicon.ico" sizes="48x48">',
    '<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png">',
    '<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png">',
    '<link rel="apple-touch-icon" href="/apple-touch-icon.png">',
    '<link rel="manifest" href="/site.webmanifest">',
  ].join('\n');
}

export function webManifest(name = 'My App'): string {
  return JSON.stringify(
    {
      name,
      short_name: name,
      start_url: '/',
      display: 'standalone',
      background_color: '#ffffff',
      theme_color: '#ffffff',
      icons: [
        { src: '/icon-192x192.png', sizes: '192x192', type: 'image/png' },
        { src: '/icon-512x512.png', sizes: '512x512', type: 'image/png' },
        { src: '/maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    },
    null,
    2,
  );
}
