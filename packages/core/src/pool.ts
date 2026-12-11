import type { Job, JobResult, WarmupJob } from './codec';

export type EngineState = 'idle' | 'loading' | 'ready' | 'error';
export type CodecFormat = WarmupJob['format'];

interface Pending { resolve(r: JobResult): void; reject(e: Error): void; onStart?: () => void }
export interface RunHooks { /** Fires when a worker picks the job up (it may have waited in the queue). */ onStart?: () => void }

/** Small fixed-size Web Worker pool. WASM codecs load lazily inside each worker. */
export class WorkerPool {
  private workers: Worker[] = [];
  private idle: Worker[] = [];
  private queue: { id: number; job: Job }[] = [];
  private pending = new Map<number, Pending>();
  private seq = 0;
  private engines = new Map<CodecFormat, EngineState>();
  private warm = new Map<CodecFormat, Promise<void>>();
  private listeners = new Set<() => void>();

  constructor(size = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1))) {
    for (let i = 0; i < size; i++) {
      const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (e) => {
        const { id, type, ok, res, error } = e.data;
        if (type === 'start') {
          this.pending.get(id)?.onStart?.();
          return;
        }
        const p = this.pending.get(id);
        this.pending.delete(id);
        this.idle.push(w);
        if (p) ok ? p.resolve(res) : p.reject(new Error(error));
        this.pump();
      };
      this.workers.push(w);
      this.idle.push(w);
    }
  }

  run(job: Job, hooks: RunHooks = {}): Promise<JobResult> {
    return new Promise((resolve, reject) => {
      const id = ++this.seq;
      this.pending.set(id, { resolve, reject, onStart: hooks.onStart });
      this.queue.push({ id, job });
      this.pump();
    });
  }

  /** Download + initialise a codec ahead of time. Safe to call repeatedly. */
  warmup(format: CodecFormat): Promise<void> {
    const existing = this.warm.get(format);
    if (existing) return existing;
    this.setEngine(format, 'loading');
    const p = this.run({ kind: 'warmup', format }).then(
      () => this.setEngine(format, 'ready'),
      () => this.setEngine(format, 'error'),
    );
    this.warm.set(format, p);
    return p;
  }

  engineState(format: CodecFormat): EngineState {
    return this.engines.get(format) ?? 'idle';
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private setEngine(format: CodecFormat, s: EngineState) {
    this.engines.set(format, s);
    this.listeners.forEach((fn) => fn());
  }

  private pump() {
    while (this.idle.length && this.queue.length) {
      const w = this.idle.pop()!;
      const next = this.queue.shift()!;
      w.postMessage(next);
    }
  }

  terminate() {
    this.workers.forEach((w) => w.terminate());
    this.pending.forEach((p) => p.reject(new Error('terminated')));
    this.pending.clear();
  }
}

let shared: WorkerPool | undefined;
export const getPool = () => (shared ??= new WorkerPool());
