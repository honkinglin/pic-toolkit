/**
 * SVG optimization with svgtidy (MIT, Rust compiled to WASM): drops editor metadata and comments, shortens
 * numbers and path data, collapses what can be. String in, string out, so it runs in a worker and in tests.
 */
import { optimize } from 'svgtidy';
import { SVG_DEFAULTS, type SvgOptions } from './svg-options';

export { SVG_DEFAULTS, type SvgOptions };

/** Content, not waste: titles and descriptions are read by screen readers, scripts may be wanted. */
const KEEP = ['removeTitle', 'removeDesc', 'removeScriptElement'];

/** Optimized markup. Throws on markup that isn't SVG/XML. */
export function optimizeSvg(svg: string, o: SvgOptions = SVG_DEFAULTS): string {
  if (!/<(?:[\w-]+:)?svg[\s>]/i.test(svg)) throw new Error('Not an SVG');
  // Scripts find elements by id.
  const keepIds = o.keepIds || /<script[\s>]/i.test(svg);
  return optimize(o.responsive ? withViewBox(svg) : svg, {
    precision: Math.max(1, Math.min(5, Math.round(o.precision))),
    disable: keepIds ? [...KEEP, 'cleanupIds'] : KEEP,
    enable: o.responsive ? ['removeDimensions'] : [],
    pretty: o.pretty,
    strict: true,
  });
}

/** Without a viewBox an SVG can't scale once width and height are gone: make one from them. */
function withViewBox(svg: string): string {
  return svg.replace(/<svg(?:\s+[^\s=>]+\s*=\s*(?:"[^"]*"|'[^']*'))*/i, (tag) => {
    if (/\sviewBox\s*=/.test(tag)) return tag;
    const px = (name: string) => tag.match(new RegExp(`\\s${name}\\s*=\\s*["']\\s*([\\d.]+)(?:px)?\\s*["']`))?.[1];
    const w = px('width'), h = px('height');
    return w && h ? `${tag} viewBox="0 0 ${w} ${h}"` : tag;
  });
}
