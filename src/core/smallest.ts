/**
 * "Auto" format for the compressor: try the formats that make sense for a file and keep the best one,
 * or the original where nothing beats it.
 */
import { convertFile, type ConvertOptions, type ConvertResult } from './convert';
import { isAnimated } from './gif-client';
import { isHeic } from './heic';
import { loadImage } from './image';
import { stripMetadata } from './metadata';
import { packQuality } from './responsive';

export type Choice = 'original' | 'lossless' | 'webp' | 'avif';
export interface SmallestResult extends ConvertResult { choice: Choice }
interface Candidate { choice: Choice; size: number; width: number; /** On WebP's scale, 0–1. */ quality?: number; fits?: boolean }

/** A lossy copy must save at least this share of the original: below it, the lost quality isn't worth it. */
const WORTH = 0.05;

/** WebP quality that looks like this AVIF quality (the inverse of packQuality). */
export const avifLooksLike = (q: number): number => (q > 0.58 ? Math.min(1, 0.75 + (q - 0.58) / 1.6) : 0.75 * (q / 0.58) ** 2.5);

/** The smallest file; an exact copy (original, lossless) wins over a lossy one that is hardly smaller. */
export function pickSmallest<T extends Candidate>(all: readonly T[]): T {
  const exact = all.filter((c) => c.choice === 'original' || c.choice === 'lossless').sort((a, b) => a.size - b.size)[0];
  const lossy = all.filter((c) => c.choice === 'webp' || c.choice === 'avif').sort((a, b) => a.size - b.size)[0];
  if (!exact || !lossy) return (exact ?? lossy)!;
  return lossy.size <= exact.size * (1 - WORTH) ? lossy : exact;
}

/** Under a size limit every candidate is about as big: take the one that kept the most pixels, then quality. */
export function pickFitting<T extends Candidate>(all: readonly T[]): T {
  return [...all].sort((a, b) => Number(b.fits ?? true) - Number(a.fits ?? true)
    || (Math.abs(a.width - b.width) > 0.02 * Math.max(a.width, b.width) ? b.width - a.width : 0)
    || (b.quality ?? 1) - (a.quality ?? 1) || a.size - b.size)[0]!;
}

/** The file as it is, without its metadata (like every other result); null if browsers can't show it. */
async function original(file: File): Promise<Blob | null> {
  if (await isHeic(file)) return null;
  if (/^image\/(gif|svg\+xml)$/.test(file.type)) return file;
  if (!/^image\/(jpeg|png|webp|avif)$/.test(file.type)) return null;
  const bytes = stripMetadata(new Uint8Array(await file.arrayBuffer()));
  return bytes && new Blob([bytes as BlobPart], { type: file.type });
}

type SmallestOptions = Pick<ConvertOptions, 'quality' | 'maxBytes' | 'signal' | 'onStart'>;

export async function convertSmallest(file: File, opts: SmallestOptions): Promise<SmallestResult> {
  const { maxBytes, signal } = opts;
  const moving = await isAnimated(file);
  const make = async (choice: Exclude<Choice, 'original'>): Promise<SmallestResult & Candidate> => {
    const avif = choice === 'avif';
    const r = await convertFile(file, {
      ...opts, format: avif ? 'avif' : 'webp', lossless: choice === 'lossless',
      quality: avif ? packQuality('avif', opts.quality ?? 0.8) : opts.quality, maxBytes: choice === 'lossless' ? undefined : maxBytes,
    });
    return { ...r, choice, size: r.blob.size, quality: r.quality === undefined ? undefined : avif ? avifLooksLike(r.quality) : r.quality };
  };
  const kept = await original(file);
  const keep = async (): Promise<SmallestResult & Candidate> => {
    const img = await loadImage(kept!);
    img.close();
    return { blob: kept!, width: img.width, height: img.height, extension: '', choice: 'original', size: kept!.size, fits: true };
  };
  signal?.throwIfAborted();
  // Photos already saved with loss, and animations (WebP picks per frame itself), gain nothing from a lossless copy.
  const exact = !moving && !/^image\/(jpeg|avif|heic|heif)$/.test(file.type) && !(await isHeic(file));
  // Only WebP keeps an animation.
  const lossy: ('webp' | 'avif')[] = moving ? ['webp'] : ['webp', 'avif'];

  if (maxBytes) {
    if (kept && kept.size <= maxBytes) return keep();
    if (exact) {
      const r = await make('lossless');
      if (r.size <= maxBytes) return { ...r, fits: true };
    }
    return pickFitting(await Promise.all(lossy.map(make)));
  }
  const made = await Promise.all([...lossy, ...(exact ? ['lossless' as const] : [])].map(make));
  return pickSmallest(kept ? [...made, await keep()] : made);
}
