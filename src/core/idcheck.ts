/**
 * ID photo checks: does the framed photo meet the size's published rules (head height, eye line, …), and
 * is the person facing the camera with a neutral face. Pure: works on numbers from the framing and the
 * face landmarks. It is an estimate to catch obvious problems before printing or uploading, not a verdict.
 */
import type { FaceState } from './face';
import type { CropRect, HeadBox, IdSpec } from './idphoto';

export type IdCheckId = 'head' | 'top' | 'eyes' | 'centre' | 'tilt' | 'pose' | 'eyesOpen' | 'expression' | 'even' | 'exposure' | 'whole' | 'sharp' | 'bg';

export interface IdCheck {
  id: IdCheckId;
  ok: boolean;
  /** What is wrong, where a check can fail in two ways. */
  why?: 'dark' | 'bright';
  /** Measured value and accepted range, as fractions of the photo height (head, top, eyes). */
  value?: number;
  range?: [number, number];
  /** The range is the authority's rule; otherwise it is common practice. */
  official?: boolean;
}

/**
 * Tolerances. ISO/IEC 19794-5 asks for ±5° of turn and nod and ±8° of tilt, but a turn or nod can't be
 * measured that finely from one picture (nearly frontal studio portraits read 5–9° and up to 10°), so only
 * clear cases are flagged. Tilt is measured exactly, from the line between the eyes.
 *
 * Light: normal studio portraits differ by up to 0.6 stops between the sides of the face, a visible shadow
 * starts at about 1. `dark` is low on purpose: it looks at the highlights of the face, which stay well above
 * it in a properly exposed photo; dark skin must never be reported as a dark photo.
 */
export const ID_LIMITS = { tilt: 5, yaw: 12, pitch: 15, blink: 0.5, smile: 0.65, mouth: 0.035, centre: 0.05, side: 1, dark: 75, burnt: 0.1 } as const;

export interface IdCheckInput {
  spec: IdSpec;
  /** The part of the source that becomes the photo. */
  rect: CropRect;
  head: HeadBox;
  /** Missing when no face was found: the checks that need one are left out. */
  face?: FaceState;
  /** Points where the person is cut off by the edge of the source picture, in the coordinates of `rect`. */
  cuts: { x: number; y: number }[];
  /** Height of the finished photo, px. */
  outHeight: number;
  bg: string;
}

export function checkIdPhoto({ spec, rect, head, face, cuts, outHeight, bg }: IdCheckInput): IdCheck[] {
  const out: IdCheck[] = [];
  const within = (id: IdCheckId, value: number, range: [number, number], official: boolean) => {
    const eps = 0.002; // about 0.1 mm: don't fail on rounding
    out.push({ id, value, range, official, ok: value >= range[0] - eps && value <= range[1] + eps });
  };
  const mm = (r: [number, number]): [number, number] => [r[0] / spec.heightMm, r[1] / spec.heightMm];
  const { rules } = spec;

  within('head', (head.chin - head.top) / rect.height, rules?.headMm ? mm(rules.headMm) : [spec.head - 0.1, spec.head + 0.1], !!rules?.headMm && !rules.typical);
  within('top', (head.top - rect.y) / rect.height, rules?.topMm ? mm(rules.topMm) : [Math.max(0.03, spec.top - 0.06), spec.top + 0.08], !!rules?.topMm);
  if (rules?.eyesMm && head.eyes !== undefined) within('eyes', (rect.y + rect.height - head.eyes) / rect.height, mm(rules.eyesMm), true);
  out.push({ id: 'centre', ok: Math.abs(head.cx - (rect.x + rect.width / 2)) <= rect.width * ID_LIMITS.centre });

  if (face) {
    out.push({ id: 'tilt', ok: Math.abs(face.roll) <= ID_LIMITS.tilt });
    if (face.look) {
      const { yaw, pitch, blink, smile } = face.look;
      out.push({ id: 'pose', ok: Math.abs(yaw) <= ID_LIMITS.yaw && Math.abs(pitch) <= ID_LIMITS.pitch });
      out.push({ id: 'eyesOpen', ok: blink < ID_LIMITS.blink });
      out.push({ id: 'expression', ok: smile < ID_LIMITS.smile && face.mouth < ID_LIMITS.mouth });
    }
    if (face.light) {
      const { side, high, burnt } = face.light;
      const why = high < ID_LIMITS.dark ? 'dark' : burnt > ID_LIMITS.burnt ? 'bright' : undefined;
      out.push({ id: 'even', ok: Math.abs(side) <= ID_LIMITS.side });
      out.push({ id: 'exposure', ok: !why, why });
    }
  }

  // The person must run out of the photo, not end inside it where the source picture did (missing top of
  // the head, a body ending in mid-air, an empty corner after straightening).
  const m = rect.height * 0.01;
  const inside = (p: { x: number; y: number }) => p.x > rect.x + m && p.x < rect.x + rect.width - m && p.y > rect.y + m && p.y < rect.y + rect.height - m;
  out.push({ id: 'whole', ok: !cuts.some(inside) });
  out.push({ id: 'sharp', ok: rect.height >= outHeight * 0.75 });
  if (spec.bg) out.push({ id: 'bg', ok: bg.toLowerCase() === spec.bg, official: true });
  return out;
}
