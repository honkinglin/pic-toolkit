/**
 * Video → GIF: which moments of the video become frames, and grabbing them. The browser decodes the
 * video (<video>, so whatever it can play: MP4/H.264, WebM, MOV on Safari…); each frame is taken by
 * seeking to its time and drawing it, so the result doesn't depend on playback speed or dropped frames.
 */
import type { GifFrame } from './gif';

export const VIDEO_FPS = [5, 10, 15, 20] as const;
export const VIDEO_SPEEDS = [0.5, 1, 1.5, 2] as const;

/**
 * Most a video GIF may hold, in total frame pixels: about 240 MB of RGBA, which phones still manage.
 * (480×270 at 10 fps: ~46 s; 640×360 at 15 fps: ~17 s.)
 */
export const VIDEO_MAX_PIXELS = 60_000_000;

export interface VideoClip {
  /** Source times in seconds. */
  start: number;
  end: number;
  /** Output frames per second. */
  fps: number;
  /** Playback speed: 2 = twice as fast as the video. */
  speed: number;
}

/**
 * The source time of each frame and how long it is shown. Frames are 1/fps apart in the GIF, i.e.
 * speed/fps apart in the video. GIF delays are whole hundredths of a second, so they are rounded on the
 * running total (15 fps → 70, 60, 70 ms, …): the GIF lasts as long as it should, without drift.
 */
export function clipFrames({ start, end, fps, speed }: VideoClip): { times: number[]; delays: number[] } {
  const step = speed / fps;
  const n = Math.max(1, Math.floor((end - start) / step + 1e-6));
  const times: number[] = [], delays: number[] = [];
  const at = (i: number) => Math.round((i * 100) / fps) * 10; // ms on the GIF's clock, rounded to 10
  for (let i = 0; i < n; i++) {
    times.push(+(start + i * step).toFixed(4));
    delays.push(Math.max(20, at(i + 1) - at(i))); // browsers slow anything under 20 ms down
  }
  return { times, delays };
}

/** Longest clip (in source seconds) that fits VIDEO_MAX_PIXELS at this size, frame rate and speed. */
export function maxClipSeconds(width: number, height: number, fps: number, speed: number): number {
  return Math.floor(((VIDEO_MAX_PIXELS / (width * height)) * speed) / fps);
}

const once = (el: HTMLMediaElement, ok: string, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  const done = () => { el.removeEventListener(ok, onOk); el.removeEventListener('error', onErr); signal?.removeEventListener('abort', onAbort); };
  const onOk = () => { done(); resolve(); };
  const onErr = () => { done(); reject(new Error(`Video can't be decoded (${el.error?.message || el.error?.code || 'error'})`)); };
  const onAbort = () => { done(); reject(new DOMException('Aborted', 'AbortError')); };
  el.addEventListener(ok, onOk);
  el.addEventListener('error', onErr);
  signal?.addEventListener('abort', onAbort);
});

type FrameVideo = HTMLVideoElement & {
  requestVideoFrameCallback?: (cb: () => void) => number;
  cancelVideoFrameCallback?: (id: number) => void;
};
/** Longest wait for the new picture after a seek. It normally takes one screen refresh (under 25 ms). */
const FRAME_WAIT_MS = 150;

/**
 * Call before loading or seeking; await the result after the event. `seeked` and `loadeddata` can fire
 * before the new picture is there to draw (WebKit on a busy machine: up to 1 seek in 300 still drew the previous frame), so
 * this waits until the browser has shown it. The wait is limited because Safari says nothing when the
 * seek stays on the same frame, and no browser does in a hidden tab.
 */
function nextPicture(v: FrameVideo): () => Promise<void> {
  if (!v.requestVideoFrameCallback) return async () => {};
  let shown = false, resolve = () => {};
  const id = v.requestVideoFrameCallback(() => { shown = true; resolve(); });
  return async () => {
    if (!shown && !document.hidden) await new Promise<void>((r) => { resolve = r; setTimeout(r, FRAME_WAIT_MS); });
    if (!shown) v.cancelVideoFrameCallback?.(id);
  };
}

/**
 * Load a video file into a muted <video> for frame grabbing, with its real duration. Recordings made in
 * the browser (MediaRecorder WebM: screen recordings, many web apps) don't store one and report
 * Infinity until the end has been seen, so that is looked up by seeking far ahead.
 */
export async function openVideo(src: string): Promise<HTMLVideoElement> {
  const v = document.createElement('video');
  v.muted = true;
  v.playsInline = true;
  v.preload = 'auto';
  const meta = once(v, 'loadeddata');
  const picture = nextPicture(v);
  v.src = src;
  await meta;
  await picture();
  if (!Number.isFinite(v.duration)) {
    const known = once(v, 'seeked');
    v.currentTime = 1e7;
    await known;
    v.currentTime = 0;
    await once(v, 'seeked');
  }
  if (!v.videoWidth || !v.videoHeight || !(v.duration > 0)) throw new Error('No video track');
  return v;
}

/** Show `t` (seconds) and wait until that frame is there to draw. */
export async function seekVideo(v: HTMLVideoElement, t: number, signal?: AbortSignal): Promise<void> {
  if (Math.abs(v.currentTime - t) < 1e-4 && v.readyState >= 2 && !v.seeking) return;
  const seeked = once(v, 'seeked', signal);
  const picture = nextPicture(v);
  v.currentTime = t;
  await seeked;
  await picture();
}

/**
 * Grab the clip's frames at width×height (RGBA, for encodeGif). `onFrame` gets the count so far.
 * Leaves the video at the last frame.
 */
export async function captureFrames(v: HTMLVideoElement, clip: VideoClip, width: number, height: number, onFrame?: (done: number, total: number) => void, signal?: AbortSignal): Promise<GifFrame[]> {
  const { times, delays } = clipFrames(clip);
  const c = new OffscreenCanvas(width, height);
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.imageSmoothingQuality = 'high';
  const frames: GifFrame[] = [];
  const last = v.duration - 0.001; // seeking exactly to the end shows nothing in some browsers
  for (let i = 0; i < times.length; i++) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    await seekVideo(v, Math.min(times[i]!, last), signal);
    g.drawImage(v, 0, 0, width, height);
    frames.push({ rgba: g.getImageData(0, 0, width, height).data, delay: delays[i]! });
    onFrame?.(i + 1, times.length);
  }
  return frames;
}
