/** Main-thread handle for the SVGO worker (big files take a while; the page stays responsive). */
import type { SvgOptions } from './svgo-options';
import type { SvgoIn, SvgoOut } from './svgo.worker';

export class SvgOptimizer {
  private worker = new Worker(new URL('./svgo.worker.ts', import.meta.url), { type: 'module' });
  private seq = 0;
  private jobs = new Map<number, { resolve(s: string): void; reject(e: Error): void }>();

  constructor() {
    this.worker.onmessage = (e: MessageEvent<SvgoOut>) => {
      const m = e.data, job = this.jobs.get(m.id);
      if (!job) return;
      this.jobs.delete(m.id);
      if ('error' in m) job.reject(new Error(m.error));
      else job.resolve(m.svg);
    };
  }

  optimize(svg: string, options: SvgOptions): Promise<string> {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.jobs.set(id, { resolve, reject });
      this.worker.postMessage({ id, svg, options } satisfies SvgoIn);
    });
  }

  dispose() { this.worker.terminate(); }
}
