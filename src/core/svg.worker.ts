/// <reference lib="webworker" />
import type { SvgOptions } from './svg-options';

export type SvgIn = { id: number; svg: string; options: SvgOptions };
export type SvgOut = { id: number; svg: string } | { id: number; error: string };

// Imported on use, not at the top: files sent while the WASM still loads would find no listener yet.
const engine = () => import('./svg-optimize');

self.onmessage = async (e: MessageEvent<SvgIn>) => {
  const { id, svg, options } = e.data;
  try {
    (self as unknown as Worker).postMessage({ id, svg: (await engine()).optimizeSvg(svg, options) } satisfies SvgOut);
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: String((err as Error)?.message ?? err) } satisfies SvgOut);
  }
};
