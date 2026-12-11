/// <reference lib="webworker" />
import { runJob, type Job } from './codec';

self.onmessage = async (e: MessageEvent<{ id: number; job: Job }>) => {
  const { id, job } = e.data;
  (self as unknown as Worker).postMessage({ id, type: 'start' });
  try {
    const res = await runJob(job);
    (self as unknown as Worker).postMessage({ id, ok: true, res }, [res.data]);
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, ok: false, error: String((err as Error)?.message ?? err) });
  }
};
