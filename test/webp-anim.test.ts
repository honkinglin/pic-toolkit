import { describe, expect, it } from 'vitest';
import { encodeGif, gifPlays, isAnimatedGif, type GifFrame } from '../src/core/gif';
import { buildAnimatedWebp, changedArea, encodeAnimatedWebp, frameFile, imageChunks, isAnimatedWebp, parseAnimatedWebp, type Pixels, type StillEncoder } from '../src/core/webp-anim';

const W = 10, H = 8;
/** White frame with a coloured box. */
function frame(box: [number, number, number, number] | null, delay = 100, rgba = [200, 0, 0, 255], back = [255, 255, 255, 255]): GifFrame {
  const d = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    const x = i % W, y = Math.floor(i / W);
    d.set(box && x >= box[0] && y >= box[1] && x < box[0] + box[2] && y < box[1] + box[3] ? rgba : back, i * 4);
  }
  return { rgba: d, delay };
}
/** A stand-in for the WebP codec: a file with one chunk, 40 bytes lossy or 20 lossless. */
function fake(lossySize = 40, losslessSize = 20) {
  const calls: (Pixels & { lossless: boolean })[] = [];
  const still: StillEncoder = async (img, { lossless }) => {
    calls.push({ ...img, lossless });
    const n = lossless ? losslessSize : lossySize, f = new Uint8Array(20 + n);
    f.set(new TextEncoder().encode(`RIFF....WEBP${lossless ? 'VP8L' : 'VP8 '}`)); new DataView(f.buffer).setUint32(16, n, true);
    return f;
  };
  return { still, calls };
}

describe('animated WebP', () => {
  it('writes and reads the container', () => {
    const data = (id: string, n: number) => imageChunks(new Uint8Array([...new TextEncoder().encode(id), n, 0, 0, 0, ...Array(n + (n & 1)).fill(7)]), 0);
    const a = {
      width: 300, height: 70000, plays: 3,
      frames: [
        { x: 0, y: 0, width: 300, height: 70000, delay: 70, blend: false, clear: false, data: data('VP8 ', 5) },
        { x: 12, y: 66000, width: 7, height: 9, delay: 100000, blend: true, clear: true, data: data('VP8L', 4) },
      ],
    };
    const file = buildAnimatedWebp(a);
    expect(isAnimatedWebp(file)).toBe(true);
    expect(new DataView(file.buffer).getUint32(4, true)).toBe(file.length - 8);
    expect(parseAnimatedWebp(file)).toEqual(a);
    expect(isAnimatedWebp(frameFile(a.frames[0]!))).toBe(false);
    // Cut short (an interrupted download): the frames that are there still come out.
    expect(parseAnimatedWebp(file.subarray(0, file.length - 40)).frames.length).toBe(1);
  });

  it('finds what changed, on even positions', () => {
    expect(changedArea(frame(null).rgba, frame(null).rgba, W, H)).toBeNull();
    expect(changedArea(frame(null).rgba, frame([5, 3, 2, 2]).rgba, W, H)).toEqual({ x: 4, y: 2, width: 3, height: 3 });
    // Invisible pixels are equal whatever color they carry.
    expect(changedArea(frame(null, 1, [], [9, 9, 9, 0]).rgba, frame(null, 1, [], [0, 0, 0, 0]).rgba, W, H)).toBeNull();
  });

  it('stores only changes, and shows repeated frames for longer', async () => {
    const { still, calls } = fake();
    const a = parseAnimatedWebp(await encodeAnimatedWebp([frame(null, 100), frame([5, 3, 2, 2], 50), frame([5, 3, 2, 2], 60), frame(null, 10)], W, H, { quality: 0.8, plays: 1 }, still));
    expect(a.frames.map((f) => [f.x, f.y, f.width, f.height, f.delay])).toEqual([[0, 0, W, H, 100], [4, 2, 3, 3, 110], [4, 2, 3, 3, 20]]);
    expect(a.plays).toBe(1);
    // Few colors: the smaller, lossless version, with unchanged pixels left out and drawn over.
    expect(a.frames.map((f) => f.blend)).toEqual([false, true, true]);
    const change = calls.filter((c) => c.lossless)[1]!;
    expect([change.data[3], change.data[(1 * 3 + 1) * 4 + 3]]).toEqual([0, 255]);
  });

  it('replaces instead of drawing over where something becomes transparent', async () => {
    const a = parseAnimatedWebp(await encodeAnimatedWebp([frame(null), frame([4, 2, 2, 2], 100, [0, 0, 0, 0])], W, H, { quality: 0.8 }, fake().still));
    expect(a.frames[1]!.blend).toBe(false);
  });

  it('uses only lossless frames when asked, even if bigger', async () => {
    const { still, calls } = fake(20, 40);
    const a = parseAnimatedWebp(await encodeAnimatedWebp([frame(null), frame([5, 3, 2, 2])], W, H, { quality: 0.8, lossless: true }, still));
    expect(a.frames.map((f) => String.fromCharCode(...f.data.slice(0, 4)))).toEqual(['VP8L', 'VP8L']);
    expect(calls.every((c) => c.lossless)).toBe(true);
  });

  it('keeps the lossy version when it is smaller', async () => {
    const { still } = fake(20, 40);
    const a = parseAnimatedWebp(await encodeAnimatedWebp([frame(null)], W, H, { quality: 0.8 }, still));
    expect(String.fromCharCode(...a.frames[0]!.data.slice(0, 4))).toBe('VP8 ');
  });
});

describe('GIF repeats', () => {
  it('reads how often a GIF plays and whether it moves', () => {
    const two = [frame(null), frame([2, 2, 2, 2])];
    expect([0, 1, 4].map((plays) => gifPlays(encodeGif(two, W, H, { plays })))).toEqual([0, 1, 4]);
    expect(isAnimatedGif(encodeGif(two, W, H))).toBe(true);
    expect(isAnimatedGif(encodeGif(two.slice(0, 1), W, H))).toBe(false);
    expect(isAnimatedGif(new Uint8Array(40))).toBe(false);
  });
});
