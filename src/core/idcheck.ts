/**
 * ID photo checks: does the framed photo meet the size's published rules (head height, eye line, …), and
 * is the person facing the camera with a neutral face. Pure: works on numbers from the framing and the
 * face landmarks. It is an estimate to catch obvious problems before printing or uploading, not a verdict.
 */
import type { FaceState } from './face';
import type { CropRect, HeadBox, IdSpec } from './idphoto';

export type IdCheckId = 'head' | 'top' | 'eyes' | 'centre' | 'tilt' | 'pose' | 'eyesOpen' | 'expression' | 'whole' | 'sharp' | 'bg';

export interface IdCheck {
  id: IdCheckId;
  ok: boolean;
  /** Measured value and accepted range, as fractions of the photo height (head, top, eyes). */
  value?: number;
  range?: [number, number];
  /** The range is the authority's rule; otherwise it is common practice. */
  official?: boolean;
}

/** Where the person is cut by the edge of the source picture (source px), if at all. */
export interface PersonEdges {
  /** Height at which the person starts touching the left/right edge; Infinity if they don't. */
  left: number;
  right: number;
}

/**
 * Tolerances. ISO/IEC 19794-5 asks for ±5° of turn and nod and ±8° of tilt, but a turn or nod can't be
 * measured that finely from one picture (nearly frontal studio portraits read 5–9° and up to 10°), so only
 * clear cases are flagged. Tilt is measured exactly, from the line between the eyes.
 */
export const ID_LIMITS = { tilt: 5, yaw: 12, pitch: 15, blink: 0.5, smile: 0.65, mouth: 0.035, centre: 0.05 } as const;

export interface IdCheckInput {
  spec: IdSpec;
  /** The part of the source that becomes the photo. */
  rect: CropRect;
  head: HeadBox;
  /** Missing when no face was found: the checks that need one are left out. */
  face?: FaceState;
  source: { width: number; height: number };
  edges: PersonEdges;
  /** Height of the finished photo, px. */
  outHeight: number;
  bg: string;
}

export function checkIdPhoto({ spec, rect, head, face, source, edges, outHeight, bg }: IdCheckInput): IdCheck[] {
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
  }

  // The person must fill the photo down to its bottom edge, not end in mid-air where the source picture did.
  const slack = rect.height * 0.01, bottom = rect.y + rect.height;
  const cutSide = (rect.x < -slack && edges.left < bottom - slack) || (rect.x + rect.width > source.width + slack && edges.right < bottom - slack);
  out.push({ id: 'whole', ok: head.top > source.height * 0.004 && bottom <= source.height + slack && !cutSide });
  out.push({ id: 'sharp', ok: rect.height >= outHeight * 0.75 });
  if (spec.bg) out.push({ id: 'bg', ok: bg.toLowerCase() === spec.bg, official: true });
  return out;
}
