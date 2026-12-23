/**
 * Link preview (Open Graph) images: what each page's card says, and the file it lives in.
 *
 * The PNGs are drawn by `pnpm og` (scripts/og.mjs) and committed under public/og: the build host has no
 * Chinese font to draw them with. A file's name contains a hash of its card, so changed text means a new
 * URL (social networks cache images by URL) and test/og.test.ts fails until `pnpm og` is run again.
 */
import { createHash } from 'node:crypto';
import { getDict, LOCALES, TOOL_IDS, TOOL_META, type Locale, type ToolId } from '../i18n/index.ts';
import { formatLabel, pairCopy, pairOf, PAIR_SLUGS, toolOf } from '../i18n/pairs.ts';

export const OG_SIZE = { width: 1200, height: 630 };
/** Raise this when the drawing in scripts/og.mjs changes, so every image gets a new URL. */
const DESIGN = 1;

export interface OgCard {
  locale: Locale;
  /** Page path without locale: '' for home. */
  path: string;
  /** The home page's has two lines. */
  title: string;
  sub: string;
  /** Short promises along the bottom. */
  points: string[];
  tint: string;
  /** What the two overlapping squares show: a tool's icon, or the two formats of a pair. */
  art: { tool: ToolId } | { from: string; to: string } | null;
}

export function ogCard(locale: Locale, path: string): OgCard {
  const d = getDict(locale);
  const { noUpload, free, oss } = d.home.trust;
  const base = { locale, path, points: [noUpload, free, oss] };
  if (!path) return { ...base, title: `${d.home.title1}\n${d.home.title2}`, sub: d.home.sub, tint: 'blue', art: null };
  const pair = pairOf(path);
  if (pair) {
    const tool = toolOf(pair);
    return { ...base, title: pairCopy(pair, locale).h1, sub: d.site.tagline, tint: TOOL_META[tool].tint, art: { from: formatLabel(pair.from), to: formatLabel(pair.to) } };
  }
  const tool = TOOL_IDS.find((id) => id === path);
  if (!tool) throw new Error(`No link preview for /${path}: add it to ogCard`);
  return { ...base, title: d.tools[tool].name, sub: d.tools[tool].short, tint: TOOL_META[tool].tint, art: { tool } };
}

/** The card in words, for og:image:alt. */
export const ogAlt = (card: OgCard) => `${card.title.replace('\n', card.locale === 'zh' ? '' : ' ')} – ${card.sub}`;

export const ogPath = (card: OgCard) =>
  `/og/${card.locale}/${card.path || 'home'}-${createHash('sha256').update(JSON.stringify([DESIGN, card])).digest('hex').slice(0, 8)}.png`;

/** Every page's card. */
export const ogCards = () => LOCALES.flatMap((l) => ['', ...TOOL_IDS, ...PAIR_SLUGS].map((p) => ogCard(l, p)));
