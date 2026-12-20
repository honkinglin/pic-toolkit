import { describe, expect, it } from 'vitest';
import { contextBox, holeMask, MASK_ON, maskBounds, pasteFill, planarRgb, scaleBox } from '../src/core/inpaint';

/** RGBA mask of w×h with the given pixels painted. */
function paint(w: number, h: number, on: [number, number][], alpha = 255) {
  const m = new Uint8ClampedArray(w * h * 4);
  for (const [x, y] of on) m[(y * w + x) * 4 + 3] = alpha;
  return m;
}
/** Holes of a model mask as "x,y" strings. */
const holes = (mask: Uint8Array, w: number) => [...mask].flatMap((v, i) => (v ? [] : [`${i % w},${Math.floor(i / w)}`]));

describe('object eraser', () => {
  it('finds the bounds of the paint, ignoring faint pixels', () => {
    expect(maskBounds(paint(10, 8, []), 10, 8)).toBeNull();
    expect(maskBounds(paint(10, 8, [[2, 3], [6, 5]]), 10, 8)).toEqual({ x: 2, y: 3, w: 5, h: 3 });
    expect(maskBounds(paint(10, 8, [[4, 4]], MASK_ON - 1), 10, 8)).toBeNull();
  });

  it('adds context around the hole, inside the image', () => {
    expect(contextBox({ x: 500, y: 400, w: 100, h: 60 }, 2000, 1000)).toEqual({ x: 400, y: 300, w: 300, h: 260 });
    // At least 48 px of context, clamped at the edges.
    expect(contextBox({ x: 10, y: 990, w: 5, h: 5 }, 2000, 1000)).toEqual({ x: 0, y: 942, w: 63, h: 58 });
  });

  it('maps a preview box to image pixels', () => {
    expect(scaleBox({ x: 10, y: 20, w: 30, h: 5 }, 0.5, 1000, 1000)).toEqual({ x: 20, y: 40, w: 60, h: 10 });
    expect(scaleBox({ x: 395, y: 0, w: 10, h: 10 }, 0.4, 1000, 1000)).toEqual({ x: 987, y: 0, w: 13, h: 25 });
  });

  it('converts RGBA to planar RGB', () => {
    const rgba = new Uint8ClampedArray([1, 2, 3, 255, 4, 5, 6, 0]);
    expect([...planarRgb(rgba, 2, 1)]).toEqual([1, 4, 2, 5, 3, 6]);
  });

  it('turns paint into the model mask (0 = fill), grown square', () => {
    const w = 7, h = 5, m = paint(w, h, [[3, 2]]);
    expect(holes(holeMask(m, w, h), w)).toEqual(['3,2']);
    expect(holes(holeMask(m, w, h, 1), w)).toEqual(['2,1', '3,1', '4,1', '2,2', '3,2', '4,2', '2,3', '3,3', '4,3']);
    // Growth stops at the image edge.
    expect(holes(holeMask(paint(3, 3, [[0, 0]]), 3, 3, 2), 3).length).toBe(9);
  });

  it('pastes the fill into the hole only and makes it opaque', () => {
    const rgba = new Uint8ClampedArray([10, 10, 10, 100, 20, 20, 20, 100]);
    const result = new Uint8Array([1, 2, 3, 4, 5, 6]); // planar: R=[1,2] G=[3,4] B=[5,6]
    pasteFill(rgba, result, new Uint8Array([255, 0]), 2, 1);
    expect([...rgba]).toEqual([10, 10, 10, 100, 2, 4, 6, 255]);
  });
});

describe('model download in parts', () => {
  it('joins <file>.0, .1, … when a host has no whole file, and checks the size', async () => {
    const { fetchModelFile } = await import('../src/core/ai-hosts');
    const files: Record<string, Uint8Array> = {
      'https://own.test/m/x.onnx.0': new Uint8Array([1, 2, 3]),
      'https://own.test/m/x.onnx.1': new Uint8Array([4, 5]),
    };
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (url: string) => {
      const body = files[url];
      if (url.startsWith('https://down.test/')) throw new TypeError('network error');
      return body ? new Response(body.slice(), { headers: { 'content-length': String(body.length) } }) : new Response(null, { status: 404 });
    }) as typeof fetch;
    try {
      const seen: number[] = [];
      const out = await fetchModelFile('m/x.onnx', ['https://down.test/', 'https://own.test/'], (_, t) => seen.push(t), 5);
      expect([...out]).toEqual([1, 2, 3, 4, 5]);
      expect(seen.every((t) => t === 5)).toBe(true);
      await expect(fetchModelFile('m/x.onnx', ['https://own.test/'], undefined, 6)).rejects.toThrow(/expected 6/);
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});

describe('transformers.js fetch of a file kept in parts', () => {
  const files: Record<string, Uint8Array> = {
    'https://own.test/m/big.onnx.0': new Uint8Array([1, 2, 3]),
    'https://own.test/m/big.onnx.1': new Uint8Array([4, 5]),
    'https://own.test/m/small.json': new Uint8Array([9]),
    'https://hf.test/m/big.onnx.0': new Uint8Array([7]),
  };
  const fake = (async (url: string, init?: RequestInit) => {
    const body = files[url];
    if (!body) return new Response(null, { status: 404 });
    return new Response(init?.method === 'HEAD' ? null : body.slice(), { headers: { 'content-length': String(body.length) } });
  }) as typeof fetch;

  it('streams the parts as one response with the total size; leaves other files and hosts alone', async () => {
    const { partsFetch } = await import('../src/core/ai-hosts');
    const f = partsFetch('https://own.test/', fake);
    const big = await f('https://own.test/m/big.onnx');
    expect(big.status).toBe(200);
    expect(big.headers.get('content-length')).toBe('5');
    expect([...new Uint8Array(await big.arrayBuffer())]).toEqual([1, 2, 3, 4, 5]);
    expect([...new Uint8Array(await (await f('https://own.test/m/small.json')).arrayBuffer())]).toEqual([9]);
    expect((await f('https://own.test/m/none.onnx')).status).toBe(404);
    expect((await f('https://hf.test/m/big.onnx')).status).toBe(404); // not the site: no parts lookup
    expect((await partsFetch(undefined, fake)('https://own.test/m/big.onnx')).status).toBe(404);
  });
});
