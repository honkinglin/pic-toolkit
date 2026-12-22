import { describe, expect, it } from 'vitest';
import { decodeGif, displayDelay, dropFrames, encodeGif, fitSize, gifDelay, gifDuration, type GifFrame } from '../src/core/gif';

/** A w×h frame filled with one colour, with an optional transparent square at the top-left. */
function frame(w: number, h: number, rgb: [number, number, number], delay: number, hole = 0): GifFrame {
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const x = i % w, y = Math.floor(i / w);
    const clear = x < hole && y < hole;
    rgba.set(clear ? [0, 0, 0, 0] : [...rgb, 255], i * 4);
  }
  return { rgba, delay };
}
const px = (f: GifFrame, w: number, x: number, y: number) => [...f.rgba.slice((y * w + x) * 4, (y * w + x) * 4 + 4)];
const buf = (b: Uint8Array) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;

describe('gif', () => {
  it('round-trips frames, colours and delays', () => {
    const frames = [frame(8, 6, [255, 0, 0], 100), frame(8, 6, [0, 255, 0], 250), frame(8, 6, [0, 0, 255], 40)];
    const done: number[] = [];
    const bytes = encodeGif(frames, 8, 6, { colors: 16 }, (n) => done.push(n));
    expect(done).toEqual([1, 2, 3]);
    expect(String.fromCharCode(...bytes.slice(0, 6))).toBe('GIF89a');
    const d = decodeGif(buf(bytes));
    expect([d.width, d.height, d.frames.length]).toEqual([8, 6, 3]);
    expect(d.frames.map((f) => f.delay)).toEqual([100, 250, 40]);
    // rgb565 quantisation keeps pure primaries close.
    const [r, g, b, a] = px(d.frames[1]!, 8, 3, 3);
    expect(r).toBeLessThan(10); expect(g).toBeGreaterThan(245); expect(b).toBeLessThan(10); expect(a).toBe(255);
  });

  it('keeps transparency, and a transparent frame does not show the previous one through', () => {
    const bytes = encodeGif([frame(6, 6, [255, 0, 0], 100), frame(6, 6, [0, 0, 255], 100, 3)], 6, 6);
    const d = decodeGif(buf(bytes));
    expect(px(d.frames[1]!, 6, 1, 1)[3]).toBe(0);
    expect(px(d.frames[1]!, 6, 5, 5).slice(2)).toEqual([255, 255]);
  });

  it('normalises delays like browsers', () => {
    expect([displayDelay(0), displayDelay(10), displayDelay(20)]).toEqual([100, 100, 20]);
    expect([gifDelay(0), gifDelay(33), gifDelay(1234)]).toEqual([20, 30, 1230]);
  });

  it('drops frames but keeps the total time', () => {
    const f = [1, 2, 3, 4, 5].map((n) => ({ n, delay: 100 }));
    const kept = dropFrames(f, 2);
    expect(kept.map((k) => [k.n, k.delay])).toEqual([[1, 200], [3, 200], [5, 100]]);
    expect(gifDuration(kept)).toBe(gifDuration(f));
    expect(f[0]!.delay).toBe(100); // input untouched
  });

  it('fits sizes without upscaling', () => {
    expect(fitSize(1920, 1080, 480)).toEqual({ width: 480, height: 270 });
    expect(fitSize(300, 200, 480)).toEqual({ width: 300, height: 200 });
  });

  it('rejects something that is not a GIF', () => {
    expect(() => decodeGif(new Uint8Array([1, 2, 3, 4]).buffer)).toThrow();
  });
});

describe('video to GIF: frame times', () => {
  it('spaces frames speed/fps apart in the video and keeps the GIF on time', async () => {
    const { clipFrames } = await import('../src/core/video');
    const a = clipFrames({ start: 1, end: 3, fps: 10, speed: 1 });
    expect(a.times.length).toBe(20);
    expect(a.times.slice(0, 3)).toEqual([1, 1.1, 1.2]);
    expect(new Set(a.delays)).toEqual(new Set([100]));
    // 15 fps: hundredths can't hold 66.7 ms, so delays alternate and add up exactly to 1 s per 15 frames.
    const b = clipFrames({ start: 0, end: 1, fps: 15, speed: 1 });
    expect(b.times.length).toBe(15);
    expect(b.delays.reduce((s, d) => s + d, 0)).toBe(1000);
    expect(new Set(b.delays)).toEqual(new Set([60, 70]));
    // Twice as fast: half the frames for the same stretch of video, same delays.
    const c = clipFrames({ start: 0, end: 2, fps: 10, speed: 2 });
    expect(c.times.length).toBe(10);
    expect(c.times[1]).toBe(0.2);
    // Never an empty GIF, never a delay browsers would slow down.
    expect(clipFrames({ start: 0, end: 0.01, fps: 5, speed: 1 }).times).toEqual([0]);
    expect(Math.min(...clipFrames({ start: 0, end: 1, fps: 20, speed: 0.5 }).delays)).toBe(50);
  });

  it('limits the clip length by total pixels', async () => {
    const { maxClipSeconds, VIDEO_MAX_PIXELS } = await import('../src/core/video');
    const s = maxClipSeconds(480, 270, 10, 1);
    expect(s * 10 * 480 * 270).toBeLessThanOrEqual(VIDEO_MAX_PIXELS);
    expect((s + 1) * 10 * 480 * 270).toBeGreaterThan(VIDEO_MAX_PIXELS);
    expect(maxClipSeconds(480, 270, 10, 2)).toBeGreaterThanOrEqual(2 * s); // faster: more video fits
  });
});
