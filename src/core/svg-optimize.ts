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
  const out = optimize(o.responsive ? withViewBox(svg) : svg, {
    precision: Math.max(1, Math.min(5, Math.round(o.precision))),
    disable: keepIds ? [...KEEP, 'cleanupIds'] : KEEP,
    enable: o.responsive ? ['removeDimensions'] : [],
    strict: true,
  });
  // Not svgtidy's own `pretty`: 0.2.1 also breaks lines inside <text>, which adds spaces to the drawing (svgtidy issue 9).
  return o.pretty ? indentSvg(out) : out;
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

/** Elements whose text (and spaces) are content: left on one line. */
const VERBATIM = /^<(?:text|style|script|title|desc|foreignObject)[\s>]/;

/** One element per line, indented by two spaces. Spaces between shapes mean nothing in SVG; text is not touched. */
export function indentSvg(svg: string): string {
  const parts = svg.match(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<(?:"[^"]*"|'[^']*'|[^'">])*>|[^<]+/g) ?? [];
  const lines: string[] = [];
  let depth = 0;
  for (let i = 0; i < parts.length; i++) {
    let p = parts[i]!;
    if (!p.trim()) continue;
    if (p.startsWith('</')) depth = Math.max(0, depth - 1);
    const at = depth;
    if (/^<[^/!?]/.test(p) && !p.endsWith('/>')) {
      if (VERBATIM.test(p)) {
        const name = p.match(/^<([^\s>]+)/)![1]!;
        for (let open = 1; open && i + 1 < parts.length;) {
          const q = parts[++i]!;
          p += q;
          if (q.startsWith(`</${name}`)) open--;
          else if (new RegExp(`^<${name}[\\s>]`).test(q) && !q.endsWith('/>')) open++;
        }
      } else depth++;
    }
    lines.push('  '.repeat(at) + p);
  }
  return `${lines.join('\n')}\n`;
}
