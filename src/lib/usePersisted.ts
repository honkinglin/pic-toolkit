import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';

const PREFIX = 'pt:';

/**
 * useState that remembers its value in localStorage, so a tool opens with the settings last used.
 * The stored value is read after the first render (pages are pre-rendered with the defaults, so reading
 * it earlier would not match the server HTML). `check` turns a stored value into a usable one, or
 * undefined to ignore it (e.g. an option that no longer exists). Pass `key` undefined to not remember.
 */
export function usePersisted<T>(key: string | undefined, initial: T, check: (v: unknown) => T | undefined = (v) => v as T): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState(initial);
  const loaded = useRef(false);
  useEffect(() => {
    if (!key) return;
    try {
      const raw = localStorage.getItem(PREFIX + key);
      const v = raw === null ? undefined : check(JSON.parse(raw));
      if (v !== undefined) setValue(v);
    } catch { /* storage blocked or bad JSON: keep the default */ }
    loaded.current = true;
  }, [key]);
  useEffect(() => {
    if (!key || !loaded.current) return;
    try { localStorage.setItem(PREFIX + key, JSON.stringify(value)); } catch { /* full or blocked */ }
  }, [key, value]);
  return [value, setValue];
}

/** For `check`: one of a fixed set of values. */
export const oneOf = <T>(options: readonly T[]) => (v: unknown) => (options.includes(v as T) ? (v as T) : undefined);
/** For `check`: a number within [min, max]. */
export const numberIn = (min: number, max: number) => (v: unknown) => (typeof v === 'number' && v >= min && v <= max ? v : undefined);
/** For `check`: the defaults with any stored fields of the same type on top. */
export const merged = <T extends object>(defaults: T) => (v: unknown) => {
  if (!v || typeof v !== 'object') return undefined;
  const out = { ...defaults };
  for (const k of Object.keys(defaults) as (keyof T)[]) {
    const s = (v as T)[k];
    if (s !== undefined && typeof s === typeof defaults[k]) out[k] = s;
  }
  return out;
};
