/**
 * Animated WebP: the container (RIFF chunks) is read and written here; single frames are ordinary WebP
 * images, encoded by the WebP codec and decoded by the browser. Pure byte work, so it runs in tests too.
 * https://developers.google.com/speed/webp/docs/riff_container
 */
import type { GifFrame } from './gif';

export interface WebpFrame {
  x: number; y: number; width: number; height: number;
  /** Display time in ms. */
  delay: number;
  /** Draw over what is there (true) or replace it, transparency included (false). */
  blend: boolean;
  /** Clear the frame's area after showing it. */
  clear: boolean;
  /** The frame's image chunks (ALPH, VP8, VP8L). */
  data: Uint8Array;
}
export interface WebpAnimation { width: number; height: number; /** Times played; 0 = forever. */ plays: number; frames: WebpFrame[] }

const tag = (b: Uint8Array, o: number) => String.fromCharCode(b[o]!, b[o + 1]!, b[o + 2]!, b[o + 3]!);
const u24 = (b: Uint8Array, o: number) => b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16);
const u32 = (b: Uint8Array, o: number) => (u24(b, o) | (b[o + 3]! << 24)) >>> 0;

/** Chunks from `from` to `to`: tag and payload; a truncated last chunk is cut at the end. */
function* chunks(b: Uint8Array, from: number, to = b.length): Generator<{ id: string; start: number; body: Uint8Array; end: number }> {
  for (let o = from; o + 8 <= to;) {
    const size = u32(b, o + 4), end = Math.min(to, o + 8 + size);
    yield { id: tag(b, o), start: o, body: b.subarray(o + 8, end), end };
    o += 8 + size + (size & 1);
  }
}

const isWebp = (b: Uint8Array) => b.length >= 16 && tag(b, 0) === 'RIFF' && tag(b, 8) === 'WEBP';
export const isAnimatedWebp = (b: Uint8Array) => isWebp(b) && tag(b, 12) === 'VP8X' && (b[20]! & 2) !== 0;

export function parseAnimatedWebp(b: Uint8Array): WebpAnimation {
  if (!isAnimatedWebp(b)) throw new Error('Not an animated WebP');
  const out: WebpAnimation = { width: u24(b, 24) + 1, height: u24(b, 27) + 1, plays: 0, frames: [] };
  for (const { id, body } of chunks(b, 12)) {
    if (id === 'ANIM' && body.length >= 6) out.plays = body[4]! | (body[5]! << 8);
    if (id !== 'ANMF' || body.length < 24) continue;
    out.frames.push({
      x: u24(body, 0) * 2, y: u24(body, 3) * 2, width: u24(body, 6) + 1, height: u24(body, 9) + 1,
      delay: u24(body, 12), blend: !(body[15]! & 2), clear: !!(body[15]! & 1), data: imageChunks(body, 16),
    });
  }
  if (!out.frames.length) throw new Error('Animated WebP without frames');
  return out;
}

/** The image data chunks of a WebP file (from byte 12) or of an ANMF chunk (from byte 16), joined. */
export function imageChunks(b: Uint8Array, from = 12): Uint8Array {
  const parts: Uint8Array[] = [];
  for (const c of chunks(b, from)) if (c.id === 'ALPH' || c.id === 'VP8 ' || c.id === 'VP8L') parts.push(chunk(c.id, c.body));
  return join(parts);
}

function join(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
function chunk(id: string, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(8 + body.length + (body.length & 1));
  for (let i = 0; i < 4; i++) out[i] = id.charCodeAt(i);
  new DataView(out.buffer).setUint32(4, body.length, true);
  out.set(body, 8);
  return out;
}
const set24 = (b: Uint8Array, o: number, v: number) => { b[o] = v; b[o + 1] = v >> 8; b[o + 2] = v >> 16; };
function riff(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const body = join([new Uint8Array([87, 69, 66, 80]), ...parts]); // "WEBP"
  return join([chunk('RIFF', body)]);
}
/** VP8X header; flags: 2 = animation, 16 = alpha. */
function vp8x(width: number, height: number, flags: number): Uint8Array {
  const b = new Uint8Array(10);
  b[0] = flags; set24(b, 4, width - 1); set24(b, 7, height - 1);
  return chunk('VP8X', b);
}

/** One frame as a WebP file of its own, for the browser's decoder. */
export function frameFile(f: Pick<WebpFrame, 'data' | 'width' | 'height'>): Uint8Array<ArrayBuffer> {
  return riff(tag(f.data, 0) === 'ALPH' ? [vp8x(f.width, f.height, 16), f.data] : [f.data]);
}

export function buildAnimatedWebp(a: WebpAnimation): Uint8Array<ArrayBuffer> {
  const anim = new Uint8Array(6); // background: transparent
  anim[4] = a.plays; anim[5] = a.plays >> 8;
  // The alpha flag is only a hint, so it is set whenever a frame may have any.
  const alpha = a.frames.some((f) => tag(f.data, 0) !== 'VP8 ');
  return riff([
    vp8x(a.width, a.height, alpha ? 18 : 2), chunk('ANIM', anim),
    ...a.frames.map((f) => {
      const h = new Uint8Array(16);
      set24(h, 0, f.x / 2); set24(h, 3, f.y / 2); set24(h, 6, f.width - 1); set24(h, 9, f.height - 1);
      set24(h, 12, Math.min(0xffffff, Math.round(f.delay)));
      h[15] = (f.blend ? 0 : 2) | (f.clear ? 1 : 0);
      return chunk('ANMF', join([h, f.data]));
    }),
  ]);
}

interface Area { x: number; y: number; width: number; height: number }

/** The smallest area holding every pixel that differs (on even x, y, as WebP needs); null if none does. */
export function changedArea(prev: Uint8ClampedArray, next: Uint8ClampedArray, w: number, h: number): Area | null {
  const a = new Uint32Array(prev.buffer, prev.byteOffset, w * h), b = new Uint32Array(next.buffer, next.byteOffset, w * h);
  let x0 = w, x1 = -1, y0 = h, y1 = -1;
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    // Two invisible pixels are the same, whatever their colors.
    if (a[i] === b[i] || (prev[i * 4 + 3] === 0 && next[i * 4 + 3] === 0)) continue;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    y1 = y;
  }
  if (x1 < 0) return null;
  x0 &= ~1; y0 &= ~1;
  return { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
}

export interface Pixels { data: Uint8ClampedArray<ArrayBuffer>; width: number; height: number }
/** Encodes pixels to a (still) WebP file. */
export type StillEncoder = (img: Pixels, o: { quality: number; lossless: boolean }) => Promise<ArrayBuffer | Uint8Array>;

/** At most this many colors: drawings, screenshots and anything that was a GIF. Often smaller without loss. */
const FEW_COLORS = 256;

/**
 * Encode full RGBA frames. Only what changed since the last frame is stored. Frames with few colors are
 * also tried without loss, and the smaller of the two is kept; with `lossless`, all are. `quality` is 0–1.
 */
export async function encodeAnimatedWebp(frames: GifFrame[], width: number, height: number, o: { quality: number; lossless?: boolean; plays?: number }, still: StillEncoder, onFrame?: (done: number) => void): Promise<Uint8Array<ArrayBuffer>> {
  const out: WebpFrame[] = [];
  const quality = Math.round(o.quality * 100);
  let prev: Uint8ClampedArray | undefined;
  for (const [i, f] of frames.entries()) {
    const area = prev ? changedArea(prev, f.rgba, width, height) : { x: 0, y: 0, width, height };
    const delay = Math.max(20, f.delay); // browsers slow shorter ones down
    if (!area) out[out.length - 1]!.delay += delay;
    else {
      const img = { data: cut(f.rgba, width, area), width: area.width, height: area.height };
      let data = o.lossless ? undefined : imageChunks(bytes(await still(img, { quality, lossless: false }))), blend = false;
      if (!data || fewColors(img.data)) {
        // Unchanged pixels left out (transparent, over the last frame) make long runs that cost next to nothing.
        const sparse = prev && onlyChanges(img.data, cut(prev, width, area));
        const exact = imageChunks(bytes(await still(sparse ? { ...img, data: sparse } : img, { quality: 100, lossless: true })));
        if (!data || exact.length <= data.length) { data = exact; blend = !!sparse; }
      }
      out.push({ ...area, delay, blend, clear: false, data });
    }
    prev = f.rgba;
    onFrame?.(i + 1);
  }
  return buildAnimatedWebp({ width, height, plays: o.plays ?? 0, frames: out });
}

const bytes = (b: ArrayBuffer | Uint8Array) => (b instanceof Uint8Array ? b : new Uint8Array(b));

function cut(src: Uint8ClampedArray, w: number, a: Area): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(a.width * a.height * 4);
  for (let y = 0; y < a.height; y++) { const s = ((a.y + y) * w + a.x) * 4; out.set(src.subarray(s, s + a.width * 4), y * a.width * 4); }
  return out;
}

function fewColors(d: Uint8ClampedArray<ArrayBuffer>): boolean {
  const px = new Uint32Array(d.buffer), seen = new Set<number>();
  let last = -1;
  for (const p of px) if (p !== last) { last = p; seen.add(p); if (seen.size > FEW_COLORS) return false; }
  return true;
}

/** `next` with its unchanged pixels transparent; undefined if a changed pixel isn't solid (it couldn't cover the old one). */
function onlyChanges(next: Uint8ClampedArray<ArrayBuffer>, prev: Uint8ClampedArray<ArrayBuffer>): Uint8ClampedArray<ArrayBuffer> | undefined {
  const out = next.slice(), a = new Uint32Array(prev.buffer), b = new Uint32Array(out.buffer);
  for (let i = 0; i < b.length; i++) {
    if (a[i] === b[i] || (prev[i * 4 + 3] === 0 && next[i * 4 + 3] === 0)) b[i] = 0;
    else if (next[i * 4 + 3] !== 255) return undefined;
  }
  return out;
}
