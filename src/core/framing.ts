/**
 * Live framing hints for the ID photo camera: from the face found in a video frame to the one thing to
 * change next. Pure: positions are fractions of the preview, so it works for any camera and screen.
 */
import type { FaceState } from './face';
import { ID_LIMITS } from './idcheck';
import type { HeadBox, IdSpec } from './idphoto';

/** The camera preview is a 3:4 box, filled by the middle of the camera picture. */
export const PREVIEW_ASPECT = 3 / 4;

export interface Guide {
  /** The photo's frame, as fractions of the preview's width (x, w) and height (y, h). */
  x: number; y: number; w: number; h: number;
  /** Head height and vertical centre, as fractions of the preview height. */
  headH: number;
  headY: number;
}

/** Largest frame of the photo's shape that leaves a margin in the preview, and the head inside it. */
export function guideFor(spec: Pick<IdSpec, 'widthMm' | 'heightMm' | 'head' | 'top'>): Guide {
  const shape = spec.widthMm / spec.heightMm / PREVIEW_ASPECT;
  const h = Math.min(0.86, 0.92 / shape), w = h * shape, y = (1 - h) / 2;
  const headH = spec.head * h;
  return { x: (1 - w) / 2, y, w, h, headH, headY: y + spec.top * h + headH / 2 };
}

/** The part of a w×h video that a preview filled like `object-fit: cover` shows. */
export function previewCrop(w: number, h: number): { x: number; y: number; width: number; height: number } {
  const width = Math.min(w, h * PREVIEW_ASPECT), height = width / PREVIEW_ASPECT;
  return { x: (w - width) / 2, y: (h - height) / 2, width, height };
}

/** `left`/`right`/`up`/`down`: where the face should go, as seen on the screen. */
export type FrameHint = 'none' | 'closer' | 'back' | 'left' | 'right' | 'up' | 'down' | 'turn' | 'tilt' | 'many' | 'dark' | 'bright' | 'side' | 'ok';

export interface FrameHintInput {
  /** Head in fractions of the preview; `cx` from the left of the camera picture (not mirrored). */
  head: Pick<HeadBox, 'top' | 'chin' | 'cx'>;
  state: FaceState;
  /** Number of faces in view. */
  count: number;
  /** The preview is mirrored (front camera). */
  mirrored: boolean;
  /** Head height (fraction of the preview) needed for enough pixels in the finished photo. */
  minHead?: number;
}

/**
 * The first problem, in the order they are best solved: distance, position, pose, then light. Size and
 * position are loose, since the photo is framed exactly afterwards; what counts is that the person is
 * large enough and complete. `last` is the hint on screen: once all is well it takes a little more to
 * lose that, so the hint doesn't flicker at a limit.
 */
export function frameHint(face: FrameHintInput | null, guide: Guide, last?: FrameHint): FrameHint {
  if (!face) return 'none';
  const { head, state, count, mirrored, minHead = 0 } = face;
  const slack = last === 'ok' ? 1.2 : 1, near = last === 'ok' ? 1.07 : 1; // distance varies far more than its noise
  const size = (head.chin - head.top) / guide.headH;
  if (size < Math.min(0.95, Math.max(0.75, minHead / guide.headH)) / near) return 'closer';
  if (size > 1.15 * near) return 'back';
  const dx = (mirrored ? 1 - head.cx : head.cx) - 0.5, dy = (head.top + head.chin) / 2 - guide.headY;
  if (Math.abs(dx) > guide.w * 0.1 * slack) return dx > 0 ? 'left' : 'right';
  if (Math.abs(dy) > guide.h * 0.08 * slack) return dy > 0 ? 'up' : 'down';
  const { look, light } = state;
  if (look && (Math.abs(look.yaw) > ID_LIMITS.yaw * slack || Math.abs(look.pitch) > ID_LIMITS.pitch * slack)) return 'turn';
  if (Math.abs(state.roll) > ID_LIMITS.tilt * slack) return 'tilt';
  if (count > 1) return 'many';
  if (light) {
    if (light.high < ID_LIMITS.dark / slack) return 'dark';
    if (light.burnt > ID_LIMITS.burnt * slack) return 'bright';
    if (Math.abs(light.side) > ID_LIMITS.side * slack) return 'side';
  }
  return 'ok';
}
