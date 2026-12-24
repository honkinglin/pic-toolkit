import { useEffect, useState } from 'react';
import { getPool, type CodecFormat, type EngineState } from '@core';

/** ico is rendered through the PNG codec; gif needs none, so it borrows it too. */
const toCodec = (f: string): CodecFormat => (f === 'ico' || f === 'gif' ? 'png' : (f as CodecFormat));

/** Starts loading a codec's WASM as soon as it is needed and reports its state. */
export function useEngine(format: string): EngineState {
  const [state, setState] = useState<EngineState>('idle');
  useEffect(() => {
    const codec = toCodec(format);
    const pool = getPool();
    const sync = () => setState(pool.engineState(codec));
    sync();
    const off = pool.subscribe(sync);
    void pool.warmup(codec);
    return off;
  }, [format]);
  return state;
}
