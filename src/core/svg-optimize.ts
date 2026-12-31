/**
 * SVG optimization with svgtidy (MIT, Rust compiled to WASM): drops editor metadata and comments, shortens
 * numbers and path data, collapses what can be. String in, string out, so it runs in a worker and in tests.
 *
 * The drawing must not change, so some of svgtidy 0.1.6's defaults are off. Found by drawing 230 files before
 * and after, and reported as github.com/honkinglin/svgtidy/issues/2 to 8; when updating svgtidy, check again and
 * drop the workarounds that are no longer needed.
 */
import { optimize } from 'svgtidy';
import { SVG_DEFAULTS, type SvgOptions } from './svg-options';

export { SVG_DEFAULTS, type SvgOptions };

/** Always off. */
const KEEP = [
  // Content, not waste: titles and descriptions are read by screen readers, scripts may be wanted.
  'removeTitle', 'removeDesc', 'removeScriptElement',
  // These also drop a default value that overrides an inherited one (stroke="none" inside <g stroke="red">): issue 5.
  'removeUnknownsAndDefaults', 'removeUselessStrokeAndFill',
];
/** Off when the file has a stylesheet: they change the elements its selectors match (`g rect`, `:nth-child`): issue 6. */
const KEEP_FOR_CSS = ['convertShapeToPath', 'convertEllipseToCircle', 'collapseGroups', 'moveGroupAttrsToElems', 'moveElemsAttrsToGroup', 'removeEmptyContainers', 'removeHiddenElems'];
/** Decimals in transforms: their factors multiply every coordinate, so scale(.0125) must not become scale(.013): issue 3. */
const TRANSFORM_PRECISION = 6;
/** Invalid XML comes back unchanged instead of as an error: then this comment is still there (issue 8). */
const PROBE = '<!--pic-toolkit-->';

/** Optimized markup. Throws on markup that isn't SVG/XML. */
export function optimizeSvg(svg: string, o: SvgOptions = SVG_DEFAULTS): string {
  if (!/<svg[\s>]/i.test(svg)) throw new Error('Not an SVG');
  const disable = [...KEEP, ...(/<style[\s>]/i.test(svg) ? KEEP_FOR_CSS : []), ...(o.keepIds || !safeIds(svg) ? ['cleanupIds'] : []), ...(o.responsive ? [] : ['removeDimensions'])];
  const first = optimize((o.responsive ? withViewBox(svg) : svg) + PROBE, { precision: Math.max(1, Math.min(5, Math.round(o.precision))), disable: [...disable, 'convertTransform'] });
  if (first.includes(PROBE)) throw new Error('Not valid XML');
  const out = optimize(first, { precision: TRANSFORM_PRECISION, disable: [...disable, 'cleanupIds'] });
  if (o.pretty) return indentSvg(out);
  // Already minimal files can come out a little longer (issue 7): keep them as they are.
  return !o.responsive && size(out) >= size(svg) ? svg : out;
}

/**
 * Can ids be shortened? svgtidy replaces them one after the other as plain text: renaming `hole` also changes
 * `url(#holes)`, and an id that is short already can meet a new short name. Then they stay as they are. Issue 2.
 */
function safeIds(svg: string): boolean {
  // References without a `#`, which are easily missed.
  if (/<script[\s>]|\saria-(?:labelledby|describedby|controls|owns|details)\s*=|\s(?:begin|end)\s*=\s*["'][^"']*[a-z_-]\.[a-z]/i.test(svg)) return false;
  const used = new Set([...svg.matchAll(/#([^\s"'()<>{};,.:]+)/g)].map((m) => m[1]!));
  const ids = [...new Set([...svg.matchAll(/\sid\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map((m) => m[1] ?? m[2]!))].filter((id) => used.has(id)).sort();
  // Sorted, an id that starts another one comes right before one of those. Unused ids are just removed.
  return ids.length < 700 && ids.every((id, i) => id.length > 2 && !ids[i + 1]?.startsWith(id));
}

const size = (s: string) => new TextEncoder().encode(s).length;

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
