/// <reference lib="webworker" />
import { optimizeSvg } from './svgo';
import type { SvgOptions } from './svgo-options';

export type SvgoIn = { id: number; svg: string; options: SvgOptions };
export type SvgoOut = { id: number; svg: string } | { id: number; error: string };

self.onmessage = (e: MessageEvent<SvgoIn>) => {
  const { id, svg, options } = e.data;
  try {
    (self as unknown as Worker).postMessage({ id, svg: optimizeSvg(svg, options) } satisfies SvgoOut);
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: String((err as Error)?.message ?? err) } satisfies SvgoOut);
  }
};
