import { useEffect, useRef, useState } from 'react';
import { paintDelta, pixelDelta, type PicSize } from '@core';
import type { PicSource } from './CompareView';

/** Larger pictures are compared at reduced size (also the canvas limit on iPhones). */
const MAX_PIXELS = 16_000_000;

export interface DiffResult { /** Share of pixels marked, 0–1. */ share: number; identical: boolean }

async function pixels(src: PicSource, w: number, h: number): Promise<Uint8ClampedArray> {
  let pic: CanvasImageSource, sw: number, sh: number;
  if (typeof src === 'string') {
    const img = new Image();
    img.src = src;
    await img.decode();
    pic = img; sw = img.naturalWidth || w; sh = img.naturalHeight || h;
  } else { pic = src; sw = src.width; sh = src.height; }
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.imageSmoothingQuality = 'high';
  // Fitted in like the pictures on screen; rounding of a resized picture is stretched away.
  const k = Math.min(w / sw, h / sh);
  const dw = w - sw * k < 2 ? w : sw * k, dh = h - sh * k < 2 ? h : sh * k;
  g.drawImage(pic, (w - dw) / 2, (h - dh) / 2, dw, dh);
  return g.getImageData(0, 0, w, h).data;
}

/** The differences between two pictures, marked in red. */
export default function DiffLayer({ before, after, box, ignore, label, onResult }: {
  before: PicSource; after: PicSource; box: PicSize; ignore: number; label: string;
  /** null while comparing, 'bad' when it failed. */
  onResult: (r: DiffResult | 'bad' | null) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [data, setData] = useState<{ base: Uint8ClampedArray; delta: Uint8Array; w: number; h: number; identical: boolean } | null>(null);
  const { width, height } = box;

  useEffect(() => {
    let live = true;
    onResult(null);
    const k = Math.min(1, Math.sqrt(MAX_PIXELS / (width * height)));
    const w = Math.max(1, Math.floor(width * k)), h = Math.max(1, Math.floor(height * k));
    void (async () => {
      try {
        const base = await pixels(before, w, h);
        const other = await pixels(after, w, h);
        if (!live) return;
        const delta = pixelDelta(base, other);
        setData({ base, delta, w, h, identical: delta.every((d) => d === 0) });
      } catch (e) { console.error(e); if (live) onResult('bad'); }
    })();
    return () => { live = false; };
  }, [before, after, width, height]); // eslint-disable-line

  useEffect(() => {
    const c = canvas.current;
    if (!c || !data) return;
    // At most once per frame while the slider moves.
    const id = requestAnimationFrame(() => {
      if (c.width !== data.w || c.height !== data.h) { c.width = data.w; c.height = data.h; }
      const g = c.getContext('2d')!, img = g.createImageData(data.w, data.h);
      const n = paintDelta(data.base, data.delta, ignore, img.data);
      g.putImageData(img, 0, 0);
      onResult({ share: n / data.delta.length, identical: data.identical });
    });
    return () => cancelAnimationFrame(id);
  }, [data, ignore]); // eslint-disable-line

  return <canvas ref={canvas} role="img" aria-label={label} />;
}
