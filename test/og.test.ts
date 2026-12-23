import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { OG_SIZE, ogCards, ogPath } from '../src/lib/og';

const PUBLIC = new URL('../public', import.meta.url).pathname;

describe('link preview images', () => {
  const paths = ogCards().map(ogPath);

  it('has an up-to-date image for every page, and no leftovers (run `pnpm og` if this fails)', () => {
    const files = ['en', 'zh'].flatMap((l) => readdirSync(`${PUBLIC}/og/${l}`).map((f) => `/og/${l}/${f}`));
    expect(files.sort()).toEqual([...paths].sort());
  });

  it('are PNGs of the declared size, small enough for every network', () => {
    for (const p of paths) {
      const png = readFileSync(PUBLIC + p);
      expect(png.subarray(1, 4).toString(), p).toBe('PNG');
      expect([png.readUInt32BE(16), png.readUInt32BE(20)], p).toEqual([OG_SIZE.width, OG_SIZE.height]);
      expect(png.length, p).toBeLessThan(300_000);
    }
  });
});
