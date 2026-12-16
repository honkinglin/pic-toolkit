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
    expect(t('gif-to-png')).toMatch(/first frame/);
    expect(t('heic-to-jpg')).toMatch(/not copied/);
    expect(t('png-to-ico')).toMatch(/16, 24, 32, 48, 64, 128 and 256/);
    expect(t('png-to-svg')).toMatch(/traces/);
  });
});
