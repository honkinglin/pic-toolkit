/**
 * Animated GIF: decode to full frames (gifuct-js, MIT), encode from RGBA frames (gifenc, MIT).
 * Pure JS on pixel arrays, so it runs in a worker and in tests.
 */
import { decompressFrames, parseGIF } from 'gifuct-js';
import { applyPalette, GIFEncoder, quantize } from 'gifenc';

export interface GifFrame {
  rgba: Uint8ClampedArray<ArrayBuffer>;
  /** Display time in ms. */
  delay: number;
}

export interface DecodedGif { width: number; height: number; frames: GifFrame[]; /** Times played; 0 = forever. */ plays: number }

/** Biggest animation decoded, in total frame pixels (4 bytes each): about 600 MB. */
export const GIF_MAX_PIXELS = 150_000_000;

/**
 * Browsers show frames with a delay of 0 or 10 ms for 100 ms (very old GIFs relied on it); keep that,
 * so the frames' times match what people see.
 */
export const displayDelay = (ms: number) => (ms <= 10 ? 100 : ms);

/** Delay to write: GIF stores hundredths of a second, and browsers slow anything under 20 ms down. */
export const gifDelay = (ms: number) => Math.max(20, Math.round(ms / 10) * 10);

/** Walk a GIF's blocks: how many images it has (counting stops at 2) and how often it plays (0 = forever). */
function scanGif(b: Uint8Array): { images: number; plays: number } {
  const out = { images: 0, plays: 1 };
  if (b.length < 13 || b[0] !== 71 || b[1] !== 73 || b[2] !== 70) return out;
  const table = (flags: number) => (flags & 128 ? 3 * 2 ** ((flags & 7) + 1) : 0);
  const skip = (o: number) => { while (o < b.length && b[o]) o += b[o]! + 1; return o + 1; };
  let o = 13 + table(b[10]!);
  while (o < b.length && out.images < 2) {
    if (b[o] === 0x2c) { out.images++; o = skip(o + 11 + table(b[o + 9]!)); }
    else if (b[o] === 0x21) {
      // NETSCAPE2.0 application block: 3, 1, repeats (after the first play).
      if (b[o + 1] === 0xff && b[o + 3] === 78 && b[o + 14] === 3) { const n = b[o + 16]! | (b[o + 17]! << 8); out.plays = n ? n + 1 : 0; }
      o = skip(o + 2);
    } else break;
  }
  return out;
}
export const gifPlays = (b: Uint8Array) => scanGif(b).plays;
export const isAnimatedGif = (b: Uint8Array) => scanGif(b).images > 1;

/** Decode every frame to a full RGBA image, applying each frame's disposal like a browser does. */
export function decodeGif(buf: ArrayBuffer): DecodedGif {
  const parsed = parseGIF(buf);
  const W = parsed.lsd.width, H = parsed.lsd.height;
  const parts = decompressFrames(parsed, true);
  if (!W || !H || !parts.length) throw new Error('Not an animated GIF');
  if (W * H * parts.length > GIF_MAX_PIXELS) throw new Error('GIF too large');
  const canvas = new Uint8ClampedArray(W * H * 4);
  const frames: GifFrame[] = [];
  for (const f of parts) {
    const { left, top, width, height } = f.dims;
    const before = f.disposalType === 3 ? canvas.slice() : null;
    // Draw the patch; its transparent pixels (alpha 0) leave what is underneath.
    for (let y = 0; y < height; y++) {
      const cy = top + y;
      if (cy < 0 || cy >= H) continue;
      for (let x = 0; x < width; x++) {
        const cx = left + x;
        if (cx < 0 || cx >= W) continue;
        const s = (y * width + x) * 4;
        if (f.patch[s + 3] === 0) continue;
        const d = (cy * W + cx) * 4;
        canvas[d] = f.patch[s]!; canvas[d + 1] = f.patch[s + 1]!; canvas[d + 2] = f.patch[s + 2]!; canvas[d + 3] = 255;
      }
    }
    frames.push({ rgba: canvas.slice(), delay: displayDelay(f.delay) });
    if (f.disposalType === 2) {
      // Restore to background: browsers clear to transparent.
      for (let y = Math.max(0, top); y < Math.min(H, top + height); y++) canvas.fill(0, (y * W + Math.max(0, left)) * 4, (y * W + Math.min(W, left + width)) * 4);
    } else if (before) canvas.set(before);
  }
  return { width: W, height: H, frames, plays: gifPlays(new Uint8Array(buf)) };
}

export interface GifEncodeOptions {
  /** Palette size per frame (2–256). */
  colors?: number;
  /** Times played; 0 (default) = forever. */
  plays?: number;
}

/**
 * Encode full RGBA frames. Each frame gets its own palette (better colour than one global palette for
 * photos and video). Pixels with alpha < 128 become transparent.
 */
export function encodeGif(frames: GifFrame[], width: number, height: number, o: GifEncodeOptions = {}, onFrame?: (done: number) => void): Uint8Array<ArrayBuffer> {
  const colors = Math.max(2, Math.min(256, Math.round(o.colors ?? 256)));
  const gif = GIFEncoder();
  const hasAlpha = frames.map((f) => { for (let p = 3; p < f.rgba.length; p += 4) if (f.rgba[p]! < 128) return true; return false; });
  // Disposal acts after a frame is shown: with any transparency, every frame clears itself so the next
  // frame's transparent pixels show the background, not leftovers.
  const dispose = hasAlpha.some(Boolean) ? 2 : -1;
  frames.forEach((f, i) => {
    const alpha = hasAlpha[i]!;
    const format = alpha ? 'rgba4444' : 'rgb565';
    const palette = quantize(f.rgba, colors, alpha ? { format, oneBitAlpha: true } : { format });
    const index = applyPalette(f.rgba, palette, format);
    const ti = alpha ? palette.findIndex((c) => c[3] === 0) : -1;
    gif.writeFrame(index, width, height, {
      palette, delay: gifDelay(f.delay), repeat: !o.plays ? 0 : o.plays === 1 ? -1 : o.plays - 1, dispose,
      ...(ti >= 0 ? { transparent: true, transparentIndex: ti } : {}),
    });
    onFrame?.(i + 1);
  });
  gif.finish();
  return gif.bytes() as Uint8Array<ArrayBuffer>;
}

/** Keep every `every`-th frame; each kept frame lasts as long as the frames it replaces. */
export function dropFrames<T extends { delay: number }>(frames: T[], every: number): T[] {
  if (every <= 1) return frames;
  const out: T[] = [];
  frames.forEach((f, i) => {
    if (i % every === 0) out.push({ ...f });
    else out[out.length - 1]!.delay += f.delay;
  });
  return out;
}

/** Total play time in ms. */
export const gifDuration = (frames: { delay: number }[]) => frames.reduce((s, f) => s + f.delay, 0);

/** Output size: (w, h) scaled down so the longer side is at most `max` (never up). */
export function fitSize(w: number, h: number, max: number): { width: number; height: number } {
  const k = Math.min(1, max / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) };
}
