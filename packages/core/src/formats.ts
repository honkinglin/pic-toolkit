/** Formats we can encode to in the browser today. */
export type OutputFormat = 'png' | 'jpeg' | 'webp' | 'avif' | 'ico';

export const OUTPUT_FORMATS: readonly OutputFormat[] = ['png', 'jpeg', 'webp', 'avif', 'ico'];

export const MIME: Record<Exclude<OutputFormat, 'ico'>, string> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  avif: 'image/avif',
};

export const EXTENSION: Record<OutputFormat, string> = {
  png: 'png',
  jpeg: 'jpg',
  webp: 'webp',
  avif: 'avif',
  ico: 'ico',
};

/** Formats that cannot carry transparency; alpha is flattened onto a background. */
export const OPAQUE_FORMATS: readonly OutputFormat[] = ['jpeg'];

export function replaceExtension(name: string, ext: string): string {
  const dot = name.lastIndexOf('.');
  return `${dot > 0 ? name.slice(0, dot) : name}.${ext}`;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}
