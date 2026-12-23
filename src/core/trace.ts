import ImageTracer, { type Color, type Segment } from 'imagetracerjs';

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

type Pixels = { width: number; height: number; data: ArrayLike<number> };

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const hex = (c: Color) => '#' + [c.r, c.g, c.b].map((v) => v.toString(16).padStart(2, '0')).join('');
/**
 * Width of the line that hides seams, in traced pixels: half of it reaches under the neighbor. Wider lines
 * thicken small details, so it is wide only where no backdrop can help (measured on photos and text).
 */
const SEAM = { backdrop: 0.5, transparent: 1 };

/** Number the areas of one color (pixels joined by an edge). `done` gets each area's pixels and outline length. */
function areas(grid: Int16Array, w: number, h: number, done?: (pixels: Int32Array, outline: number) => void): { label: Int32Array; count: number } {
  const label = new Int32Array(grid.length).fill(-1), list = new Int32Array(grid.length);
  let count = 0;
  for (let s = 0; s < grid.length; s++) {
    if (label[s] !== -1) continue;
    const color = grid[s]!;
    let next = 0, end = 0, outline = 0;
    const visit = (q: number, inside: boolean) => {
      if (!inside || grid[q] !== color) outline++;
      else if (label[q] === -1) { label[q] = count; list[end++] = q; }
    };
    label[s] = count; list[end++] = s;
    while (next < end) {
      const p = list[next++]!, x = p % w;
      visit(p - 1, x > 0); visit(p + 1, x < w - 1); visit(p - w, p >= w); visit(p + w, p + w < w * h);
    }
    done?.(list.subarray(0, end), outline);
    count++;
  }
  return { label, count };
}

/**
 * Remove areas whose outline is shorter than `min`: the areas around them grow into the space, each pixel
 * taking the neighboring color closest to its own. (Just leaving them out would leave holes in the picture.)
 */
export function dropSmallAreas(grid: Int16Array, img: Pixels, palette: Color[], min: number): void {
  const { width: w, height: h, data } = img;
  let todo: number[] = [];
  areas(grid, w, h, (pixels, outline) => { if (outline < min) for (const p of pixels) todo.push(p); });
  if (todo.length === grid.length) return; // nothing left to grow
  const open = new Uint8Array(grid.length);
  for (const p of todo) open[p] = 1;
  while (todo.length) {
    const rest: number[] = [], filled: number[] = [], colors: number[] = [];
    for (const p of todo) {
      const x = p % w, i = p * 4, a = data[i + 3]!;
      let best = -1, least = Infinity;
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w < grid.length ? p + w : -1]) {
        if (q < 0 || open[q]) continue;
        const c = palette[grid[q]!]!;
        // Weighted by opacity: the color of a see-through pixel means nothing.
        const d = Math.abs(c.a - a) + (Math.abs(c.r * c.a - data[i]! * a) + Math.abs(c.g * c.a - data[i + 1]! * a) + Math.abs(c.b * c.a - data[i + 2]! * a)) / 255;
        if (d < least) { least = d; best = grid[q]!; }
      }
      if (best < 0) rest.push(p); else { filled.push(p); colors.push(best); }
    }
    filled.forEach((p, i) => { grid[p] = colors[i]!; open[p] = 0; });
    todo = rest;
  }
}

/**
 * Pure bitmap → SVG tracing. No DOM, so it runs in workers and under Node tests.
 *
 * Every area gets its own curves, so neighbors never line up exactly. To keep the background from showing
 * through: shapes are painted from large to small, without cutting out what a later shape covers anyway;
 * a shape that a later one touches from outside gets a thin line in its own color, which ends up under that
 * neighbor; and a picture without transparency gets a backdrop. Edges to transparent parts are left alone.
 */
export function traceImageData(img: Pixels, opts: TraceOptions): string {
  const { width: w, height: h } = img;
  const d = clamp01(opts.detail ?? 0.5);
  const scale = opts.scale ?? 1;
  // detail → how closely curves follow the outline, and how small a shape may be
  const fit = lerp(3, 0.4, d);
  const tracer = ImageTracer.checkoptions({
    colorsampling: opts.mode === 'bw' ? 0 : 2,
    numberofcolors: opts.mode === 'bw' ? 2 : Math.min(32, Math.max(2, Math.round(opts.colors ?? 16))),
    colorquantcycles: 3,
    blurradius: 0,
  });
  const q = ImageTracer.colorquantization(img, tracer);
  const { palette } = q;

  const grid = new Int16Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) grid[y * w + x] = q.array[y + 1]![x + 1]!;
  dropSmallAreas(grid, img, palette, Math.round(lerp(40, 0, d)));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) q.array[y + 1]![x + 1] = grid[y * w + x]!;

  // Averaging can leave a solid color a little short of 255.
  const solid = palette.map((c) => c.a >= 250);
  /** Summed-area table: see-through pixels in any rectangle at once. */
  const W = w + 1, sums = new Int32Array(W * (h + 1));
  for (let y = 0; y < h; y++) {
    for (let x = 0, row = 0; x < w; x++) {
      if (!solid[grid[y * w + x]!]) row++;
      sums[(y + 1) * W + x + 1] = sums[y * W + x + 1]! + row;
    }
  }
  const seeThrough = (x0: number, y0: number, x1: number, y1: number) => {
    x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(w, x1); y1 = Math.min(h, y1);
    return sums[y1 * W + x1]! - sums[y0 * W + x1]! - sums[y1 * W + x0]! + sums[y0 * W + x0]! > 0;
  };

  const num = (v: number) => String(+(v * scale).toFixed(1));
  const ring = (s: Segment[]) => `M${num(s[0]!.x1)} ${num(s[0]!.y1)}${s.map((g) => `${g.type}${num(g.x2)} ${num(g.y2)}${g.x3 === undefined ? '' : ` ${num(g.x3)} ${num(g.y3!)}`}`).join('')}Z`;

  interface Shape { color: number; area: number; points: { x: number; y: number }[]; path: string; cut: boolean; edge: boolean }
  const shapes: Shape[] = [];
  palette.forEach((c, color) => {
    if (!c.a) return;
    const found = ImageTracer.pathscan(ImageTracer.layeringstep(q, color), 0);
    const traced = ImageTracer.batchtracepaths(ImageTracer.internodes(found, tracer), fit, fit);
    found.forEach((p, i) => {
      if (p.isholepath) return;
      let area = 0, edge = false;
      p.points.forEach((a, j) => {
        const b = p.points[(j + 1) % p.points.length]!;
        area += a.x * b.y - b.x * a.y;
        edge ||= seeThrough(a.x - 1, a.y - 1, a.x + 1, a.y + 1);
      });
      const holes = p.holechildren.filter((k) => !solid[color] || seeThrough(...found[k]!.boundingbox));
      shapes.push({ color, area: Math.abs(area) / 2, points: p.points, edge, cut: holes.length > 0, path: [i, ...holes].map((k) => ring(traced[k]!.segments)).join('') });
    });
  });
  shapes.sort((a, b) => b.area - a.area);

  // Which shape each pixel area belongs to, in painting order.
  const { label, count } = areas(grid, w, h);
  const order = new Int32Array(count).fill(-1);
  /** The pixels on both sides of every step of an outline. */
  const alongEdge = (s: Shape, see: (p: number) => void) => s.points.forEach((a, j) => {
    const b = s.points[(j + 1) % s.points.length]!, x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
    if (x < w && y < h) see(y * w + x);
    if (a.y === b.y) { if (y > 0) see((y - 1) * w + x); } else if (x > 0) see(y * w + x - 1);
  });
  shapes.forEach((s, i) => alongEdge(s, (p) => { if (grid[p] === s.color) order[label[p]!] = i; }));

  const paths = shapes.map((s, i) => {
    const c = palette[s.color]!, fill = hex(c);
    let line = s.cut;
    if (!line) alongEdge(s, (p) => { if (grid[p] !== s.color && order[label[p]!]! > i) line = true; });
    const look = !solid[s.color] ? ` opacity="${+(c.a / 255).toFixed(3)}"` : line && !s.edge ? ` stroke="${fill}"` : '';
    return `<path fill="${fill}"${look} d="${s.path}"/>`;
  });
  const sw = Math.round(w * scale), sh = Math.round(h * scale);
  const opaque = !seeThrough(0, 0, w, h);
  const backdrop = opaque && shapes[0]!.area < w * h ? `<path fill="${hex(palette[shapes[0]!.color]!)}" d="M0 0H${sw}V${sh}H0Z"/>` : '';
  return `<svg width="${sw}" height="${sh}" viewBox="0 0 ${sw} ${sh}" xmlns="http://www.w3.org/2000/svg">`
    + `<g fill-rule="evenodd" stroke-width="${+((opaque ? SEAM.backdrop : SEAM.transparent) * scale).toFixed(2)}" stroke-linejoin="round">${backdrop}${paths.join('')}</g></svg>`;
}
