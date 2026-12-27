import { describe, expect, it } from 'vitest';
import { packQuality } from '../src/core/responsive';
import { avifLooksLike, pickFitting, pickSmallest, type Choice } from '../src/core/smallest';

const c = (choice: Choice, size: number, width = 1000, quality?: number, fits?: boolean) => ({ choice, size, width, quality, fits });

it('avifLooksLike undoes packQuality', () => {
  for (const q of [0.05, 0.3, 0.6, 0.75, 0.8, 0.95, 1]) expect(avifLooksLike(packQuality('avif', q))).toBeCloseTo(q, 5);
});

describe('pickSmallest', () => {
  it('takes the smallest', () => {
    expect(pickSmallest([c('webp', 60), c('avif', 50), c('lossless', 300), c('original', 400)]).choice).toBe('avif');
    expect(pickSmallest([c('webp', 60), c('avif', 50), c('lossless', 40), c('original', 400)]).choice).toBe('lossless');
    expect(pickSmallest([c('webp', 60), c('avif', 70)]).choice).toBe('webp');
  });
  it('keeps every pixel when a lossy copy saves under 5%', () => {
    expect(pickSmallest([c('webp', 97), c('original', 100)]).choice).toBe('original');
    expect(pickSmallest([c('webp', 94), c('original', 100)]).choice).toBe('webp');
    expect(pickSmallest([c('avif', 98), c('lossless', 100), c('original', 200)]).choice).toBe('lossless');
  });
});

describe('pickFitting', () => {
  it('prefers fitting, then size in pixels, then quality', () => {
    expect(pickFitting([c('webp', 90, 1000, 0.9, false), c('avif', 90, 500, 0.6, true)]).choice).toBe('avif');
    expect(pickFitting([c('webp', 90, 700, 0.9, true), c('avif', 90, 1000, 0.6, true)]).choice).toBe('avif');
    expect(pickFitting([c('webp', 90, 1000, 0.7, true), c('avif', 80, 1000, 0.6, true)]).choice).toBe('webp');
  });
});
