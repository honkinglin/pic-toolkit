import { useEffect, useState } from 'react';
import { getPool, type CodecFormat, type EngineState } from '@pic-toolkit/core';

/** ico is rendered through the PNG codec. */
const toCodec = (f: string): CodecFormat => (f === 'ico' ? 'png' : (f as CodecFormat));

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
