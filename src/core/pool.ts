import type { Job, JobResult, WarmupJob } from './codec';

export type EngineState = 'idle' | 'loading' | 'ready' | 'error';
export type CodecFormat = WarmupJob['format'];

interface Pending { resolve(r: JobResult): void; reject(e: Error): void; onStart?: () => void; worker?: Worker }
export interface RunHooks {
  /** Fires when a worker picks the job up (it may have waited in the queue). */
  onStart?: () => void;
  /** Aborting drops a queued job, or stops a running one by replacing its worker. Rejects with an AbortError. */
  signal?: AbortSignal;
}

export const abortError = () => new DOMException('Cancelled', 'AbortError');
export const isAbort = (e: unknown) => e instanceof DOMException && e.name === 'AbortError';

export type WorkerFactory = () => Worker;
const defaultFactory: WorkerFactory = () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });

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

  constructor(
    private size = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1)),
    private factory: WorkerFactory = defaultFactory,
  ) {
    for (let i = 0; i < size; i++) this.spawn();
  }

  private spawn() {
    const w = this.factory();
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
    // The worker's script didn't load (offline, a new version was published, or Safari stopped it while
    // leaving the page) or it crashed. Fail its job instead of waiting forever; the next job gets a new one.
    w.onerror = () => {
      w.terminate();
      this.workers = this.workers.filter((x) => x !== w);
      this.idle = this.idle.filter((x) => x !== w);
      for (const [id, p] of this.pending) if (p.worker === w) { this.pending.delete(id); p.reject(new Error('Worker failed')); }
      this.pump();
    };
    this.workers.push(w);
    this.idle.push(w);
  }

  run(job: Job, hooks: RunHooks = {}): Promise<JobResult> {
    const { signal } = hooks;
    if (signal?.aborted) return Promise.reject(abortError());
    return new Promise((resolve, reject) => {
      const id = ++this.seq;
      const onAbort = () => this.cancel(id);
      const done = () => signal?.removeEventListener('abort', onAbort);
      this.pending.set(id, { resolve: (r) => { done(); resolve(r); }, reject: (e) => { done(); reject(e); }, onStart: hooks.onStart });
      signal?.addEventListener('abort', onAbort, { once: true });
      this.queue.push({ id, job });
      this.pump();
    });
  }

  private cancel(id: number) {
    const p = this.pending.get(id);
    if (!p) return;
    this.pending.delete(id);
    const qi = this.queue.findIndex((q) => q.id === id);
    if (qi >= 0) {
      this.queue.splice(qi, 1);
    } else if (p.worker) {
      // Running: WASM can't be interrupted, so drop the worker and start a fresh one.
      p.worker.terminate();
      this.workers = this.workers.filter((w) => w !== p.worker);
      this.spawn();
      // Defer: jobs aborted by the same signal are removed from the queue before anything is dispatched.
      queueMicrotask(() => this.pump());
    }
    p.reject(abortError());
  }

  /** Download + initialise a codec ahead of time. Safe to call repeatedly. */
  warmup(format: CodecFormat): Promise<void> {
    const existing = this.warm.get(format);
    if (existing) return existing;
    this.setEngine(format, 'loading');
    const p = this.run({ kind: 'warmup', format }).then(
      () => this.setEngine(format, 'ready'),
      () => { this.warm.delete(format); this.setEngine(format, 'error'); }, // may be tried again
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
    while (this.queue.length) {
      if (!this.idle.length && this.workers.length < this.size) this.spawn(); // one had failed
      if (!this.idle.length) return;
      const w = this.idle.pop()!;
      const next = this.queue.shift()!;
      const p = this.pending.get(next.id);
      if (p) p.worker = w;
      const src = 'file' in next.job ? next.job.file : undefined;
      w.postMessage(next, typeof ImageBitmap !== 'undefined' && src instanceof ImageBitmap ? [src] : []);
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
