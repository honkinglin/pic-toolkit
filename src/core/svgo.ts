/**
 * SVG optimization with SVGO (MIT): its default preset (drops editor metadata and comments, shortens
 * numbers and path data, merges and collapses what can be), plus a few choices people commonly need.
 * Pure (string in, string out), so it runs in a worker and in tests.
 */
import { optimize, type Config } from 'svgo/browser';
import { SVG_DEFAULTS, type SvgOptions } from './svgo-options';

export { SVG_DEFAULTS, type SvgOptions };

export function svgoConfig(o: SvgOptions): Config {
  return {
    multipass: true,
    floatPrecision: Math.max(1, Math.min(5, Math.round(o.precision))),
    js2svg: o.pretty ? { pretty: true, indent: 2 } : undefined,
    plugins: [
      { name: 'preset-default', params: { overrides: o.keepIds ? { cleanupIds: false } : {} } },
      ...(o.responsive ? (['removeDimensions'] as const) : []),
    ],
  };
}

/** Optimized markup. Throws on markup that isn't SVG/XML. */
export function optimizeSvg(svg: string, o: SvgOptions = SVG_DEFAULTS): string {
  if (!/<svg[\s>]/i.test(svg)) throw new Error('Not an SVG');
  return optimize(svg, svgoConfig(o)).data;
}
