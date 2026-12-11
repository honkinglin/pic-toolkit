import ImageTracer from 'imagetracerjs';

export type TraceMode = 'color' | 'bw';

export interface TraceOptions {
  mode: TraceMode;
  /** Palette size for color mode, 2–32. */
  colors?: number;
  /** 0 = smooth & small, 1 = detailed & large. */
  detail?: number;
  /** Multiply output coordinates (traced bitmap may be smaller than the original). */
  scale?: number;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** Pure bitmap → SVG tracing. No DOM, so it runs in workers and under Node tests. */
export function traceImageData(img: { width: number; height: number; data: ArrayLike<number> }, opts: TraceOptions): string {
  const d = clamp01(opts.detail ?? 0.5);
  const scale = opts.scale ?? 1;
  const tracer = {
    // detail → how aggressively tiny shapes are dropped and curves are fitted
    pathomit: Math.round(lerp(40, 0, d)),
    ltres: lerp(3, 0.4, d),
    qtres: lerp(3, 0.4, d),
    colorsampling: opts.mode === 'bw' ? 0 : 2,
    numberofcolors: opts.mode === 'bw' ? 2 : Math.min(32, Math.max(2, Math.round(opts.colors ?? 16))),
    colorquantcycles: 3,
    blurradius: 0,
    strokewidth: 0,
    roundcoords: 1,
    viewbox: true,
    desc: false,
    scale,
  };
  let svg = ImageTracer.imagedataToSVG(img, tracer);
  // Fully transparent layers (from PNG alpha) only add weight.
  svg = svg.replace(/<path[^>]*\bopacity="0"[^>]*\/>\s*/g, '');
  const w = Math.round(img.width * scale);
  const h = Math.round(img.height * scale);
  return svg.replace('<svg ', `<svg width="${w}" height="${h}" `);
}
