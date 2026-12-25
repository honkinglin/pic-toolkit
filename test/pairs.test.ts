import { describe, expect, it } from 'vitest';
import { TOOL_IDS } from '../src/i18n';
import { pairCopy, PAIRS, PAIR_SLUGS, POPULAR } from '../src/i18n/pairs';

describe('format landing pages', () => {
  it('have unique slugs that never clash with a tool', () => {
    expect(new Set(PAIR_SLUGS).size).toBe(PAIR_SLUGS.length);
    for (const s of PAIR_SLUGS) expect(TOOL_IDS as readonly string[]).not.toContain(s);
    for (const s of POPULAR) expect(PAIR_SLUGS).toContain(s);
    expect(PAIRS.some((p) => p.from === p.to)).toBe(false);
  });

  it('have complete copy in both languages, with titles and descriptions of their own', () => {
    for (const l of ['en', 'zh'] as const) {
      const titles = new Set<string>(), descs = new Set<string>();
      for (const p of PAIRS) {
        const c = pairCopy(p, l);
        expect(c.steps.length).toBe(3);
        expect(c.faq.length).toBeGreaterThanOrEqual(2);
        expect(c.table).toHaveLength(6);
        for (const s of [c.title, c.h1, c.desc, c.lead, ...c.steps, ...c.notes, ...c.faq.flatMap((f) => [f.q, f.a])]) expect(s).not.toMatch(/undefined|\{\w+\}/);
        titles.add(c.title); descs.add(c.desc);
      }
      expect(titles.size).toBe(PAIRS.length);
      expect(descs.size).toBe(PAIRS.length);
    }
  });

  it('say what actually happens for the pair', () => {
    const t = (slug: string) => JSON.stringify(pairCopy(PAIRS.find((p) => p.slug === slug)!, 'en'));
    expect(t('png-to-jpg')).toMatch(/become white/);
    expect(t('png-to-webp')).not.toMatch(/become white/);
    expect(t('png-to-webp')).toMatch(/tick Lossless/);
    expect(t('gif-to-png')).toMatch(/first frame/);
    expect(t('gif-to-webp')).toMatch(/stay animated/);
    expect(t('gif-to-webp')).not.toMatch(/first frame/);
    expect(t('webp-to-gif')).toMatch(/stay animated.*256 colours/);
    expect(t('gif-to-avif')).toMatch(/first frame/);
    expect(t('mp4-to-webp')).not.toMatch(/a GIF in your browser|Make GIF/);
    expect(t('heic-to-jpg')).toMatch(/not copied/);
    expect(t('png-to-ico')).toMatch(/16, 24, 32, 48, 64, 128 and 256/);
    expect(t('png-to-svg')).toMatch(/traces/);
    // Video pages: no "batch" or "quality" talk; sound, colours and HEVC where they apply.
    expect(t('mp4-to-gif')).toMatch(/no sound/);
    expect(t('mp4-to-gif')).not.toMatch(/many files|quality slider|ZIP/);
    expect(t('mov-to-gif')).toMatch(/HEVC/);
    expect(t('webm-to-gif')).toMatch(/don’t store their length/);
  });

  it('send each pair to the tool that does it', async () => {
    const { toolOf } = await import('../src/i18n/pairs');
    const tool = (slug: string) => toolOf(PAIRS.find((p) => p.slug === slug)!);
    expect([tool('heic-to-jpg'), tool('png-to-svg'), tool('mp4-to-gif'), tool('mov-to-gif'), tool('webm-to-gif')]).toEqual(['convert', 'vectorize', 'video-to-gif', 'video-to-gif', 'video-to-gif']);
  });
});
