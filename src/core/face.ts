/**
 * Face landmarks with MediaPipe Face Landmarker (Apache-2.0), loaded on demand. The runtime WASM and
 * the model are served by the site itself (see astro.config.mjs), never from Google's CDN.
 */
import type { FaceLandmarker } from '@mediapipe/tasks-vision';
import type { Rect } from './transform';

export interface Pt { x: number; y: number }
/** Key face points in pixels of the analysed image. */
export interface FacePoints {
  /** Top of the face mesh (upper forehead, below the hairline). */
  forehead: Pt;
  chin: Pt;
  /** Left/right edge of the face at cheek level (image left/right). */
  left: Pt;
  right: Pt;
  /** Eye centres (iris), image left/right. */
  eyeL: Pt;
  eyeR: Pt;
}

// Face mesh indices: 10 forehead top, 152 chin, 234/454 face sides, 468/473 iris centres.
const IDX = { forehead: 10, chin: 152, left: 234, right: 454, eyeL: 468, eyeR: 473 } as const;

/** Normalised landmarks (0–1) → key points in pixels. Picks the iris that is on the image left. */
export function faceFromLandmarks(lm: ArrayLike<Pt>, w: number, h: number): FacePoints {
  const p = (i: number): Pt => ({ x: lm[i]!.x * w, y: lm[i]!.y * h });
  const a = p(IDX.eyeL), b = p(IDX.eyeR), l = p(IDX.left), r = p(IDX.right);
  return {
    forehead: p(IDX.forehead), chin: p(IDX.chin),
    left: l.x <= r.x ? l : r, right: l.x <= r.x ? r : l,
    eyeL: a.x <= b.x ? a : b, eyeR: a.x <= b.x ? b : a,
  };
}

let landmarker: Promise<FaceLandmarker> | undefined;
/** Faces found per detector call (per tile when searching a group photo). */
const MAX_FACES = 12;

/** Load once. `wasmBase` holds vision_wasm_internal.{js,wasm}; `modelUrl` is face_landmarker.task. */
export function loadFaceLandmarker(wasmBase: string, modelUrl: string): Promise<FaceLandmarker> {
  landmarker ??= (async () => {
    const { FaceLandmarker, FilesetResolver } = await import('@mediapipe/tasks-vision');
    const fileset = await FilesetResolver.forVisionTasks(wasmBase);
    return FaceLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: modelUrl, delegate: 'CPU' },
      runningMode: 'IMAGE',
      numFaces: MAX_FACES,
      outputFaceBlendshapes: true,
      outputFacialTransformationMatrixes: true,
    });
  })();
  landmarker.catch(() => { landmarker = undefined; }); // allow a retry after a failed download
  return landmarker;
}

/** How the head is held and what the face does, for the ID photo checks. */
export interface FaceState {
  /** Head tilted towards a shoulder, in degrees (line between the eyes). */
  roll: number;
  /** Gap between the lips as a share of the face height. */
  mouth: number;
  look?: {
    /** Head turned left/right and up/down, in degrees; 0 faces the camera. */
    yaw: number;
    pitch: number;
    /** 0 open … 1 closed, for the more closed eye. */
    blink: number;
    /** 0 neutral … 1 broad smile. */
    smile: number;
  };
}

/**
 * Head pose from MediaPipe's facial transformation matrix (4×4, column-major): where the face's
 * forward axis points.
 */
export function poseFromMatrix(m: ArrayLike<number>): { yaw: number; pitch: number } {
  const deg = 180 / Math.PI, [x, y, z] = [m[8]!, m[9]!, m[10]!];
  return { yaw: Math.atan2(x, z) * deg, pitch: Math.atan2(y, Math.hypot(x, z)) * deg };
}

/** Tilt and mouth opening from normalised landmarks (inner lip centres: 13, 14). */
export function faceState(lm: ArrayLike<Pt>, w: number, h: number): FaceState {
  const f = faceFromLandmarks(lm, w, h);
  const dist = (a: Pt, b: Pt) => Math.hypot((a.x - b.x) * w, (a.y - b.y) * h);
  return {
    roll: (Math.atan2(f.eyeR.y - f.eyeL.y, f.eyeR.x - f.eyeL.x) * 180) / Math.PI,
    mouth: dist(lm[13]!, lm[14]!) / Math.max(1e-6, dist(lm[IDX.forehead]!, lm[IDX.chin]!)),
  };
}

/** Detect faces; returns the largest one (by face width) in pixels of `image`, or null. */
export async function detectFace(image: ImageBitmap | HTMLCanvasElement, wasmBase: string, modelUrl: string): Promise<{ face: FacePoints; state: FaceState; count: number } | null> {
  const fl = await loadFaceLandmarker(wasmBase, modelUrl);
  const faces = fl.detect(image).faceLandmarks.map((lm) => faceFromLandmarks(lm, image.width, image.height));
  if (!faces.length) return null;
  faces.sort((a, b) => (b.right.x - b.left.x) - (a.right.x - a.left.x));
  const face = faces[0]!;

  // Look again at the face alone, centred: the pose is worked out for a camera pointing at the middle of
  // the picture, so a face near the top of a portrait would read as nodding.
  const S = 512, k = S / (2.5 * Math.max(1, Math.hypot(face.chin.x - face.forehead.x, face.chin.y - face.forehead.y)));
  const c = new OffscreenCanvas(S, S), g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.setTransform(k, 0, 0, k, S / 2 - (k * (face.left.x + face.right.x)) / 2, S / 2 - (k * (face.forehead.y + face.chin.y)) / 2);
  g.drawImage(image, 0, 0);
  const near = fl.detect(g.getImageData(0, 0, S, S));
  // The face in the middle, should a neighbour be in the picture.
  const off = (lm: ArrayLike<Pt>) => Math.hypot(lm[1]!.x - 0.5, lm[1]!.y - 0.5);
  const i = near.faceLandmarks.reduce((best, lm, n, all) => (best < 0 || off(lm) < off(all[best]!) ? n : best), -1);
  if (i < 0) return { face, count: faces.length, state: { roll: (Math.atan2(face.eyeR.y - face.eyeL.y, face.eyeR.x - face.eyeL.x) * 180) / Math.PI, mouth: 0 } };
  const state = faceState(near.faceLandmarks[i]!, S, S);
  const matrix = near.facialTransformationMatrixes?.[i], shapes = near.faceBlendshapes?.[i]?.categories;
  if (matrix && shapes) {
    const shape = (name: string) => shapes.find((x) => x.categoryName === name)?.score ?? 0;
    state.look = {
      ...poseFromMatrix(matrix.data),
      blink: Math.max(shape('eyeBlinkLeft'), shape('eyeBlinkRight')),
      smile: (shape('mouthSmileLeft') + shape('mouthSmileRight')) / 2,
    };
  }
  return { face, state, count: faces.length };
}

// ---- Every face in a photo (auto redact) ----

/**
 * Square tiles of side `tile`, overlapping by a quarter, covering a w×h image (edge tiles are moved
 * inside rather than cut). The detector looks at a whole input at low resolution, so small faces in a
 * group photo are only found on tiles.
 */
export function faceTiles(w: number, h: number, tile: number): Rect[] {
  const side = Math.min(tile, w, h), step = side * 0.75;
  const starts = (len: number) => {
    const n = Math.max(1, Math.ceil((len - side) / step) + 1);
    return Array.from({ length: n }, (_, i) => (n === 1 ? 0 : Math.round((i * (len - side)) / (n - 1))));
  };
  return starts(h).flatMap((y) => starts(w).map((x) => ({ x, y, w: side, h: side })));
}

/** Bounds of normalised landmarks of a tile at `t`, in image pixels. */
export function landmarkBox(lm: ArrayLike<Pt>, t: Rect): Rect {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < lm.length; i++) {
    const p = lm[i]!;
    x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
  }
  return { x: t.x + x0 * t.w, y: t.y + y0 * t.h, w: (x1 - x0) * t.w, h: (y1 - y0) * t.h };
}

/** Grow a face-mesh box to cover the whole head (hair above, ears at the sides), inside the image. */
export function padFaceBox(b: Rect, W: number, H: number): Rect {
  const x0 = Math.max(0, b.x - b.w * 0.15), x1 = Math.min(W, b.x + b.w * 1.15);
  const y0 = Math.max(0, b.y - b.h * 0.3), y1 = Math.min(H, b.y + b.h * 1.08);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Intersection of two boxes as a share of the smaller one (0–1). */
export const overlap = (a: Rect, b: Rect) => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? (w * h) / Math.min(a.w * a.h, b.w * b.h) : 0;
};

/**
 * One box per face: the same face found on several tiles (or a tile and the whole image) is kept once,
 * as its largest box. Boxes overlap when their intersection covers half of the smaller one.
 */
export function mergeFaceBoxes(boxes: Rect[]): Rect[] {
  const out: Rect[] = [];
  for (const b of [...boxes].sort((p, q) => q.w * q.h - p.w * p.h)) if (!out.some((o) => overlap(o, b) > 0.5)) out.push(b);
  return out.sort((p, q) => p.y - q.y || p.x - q.x);
}

/** Longest side the detector gets for one input; tiles are scaled down to this. */
const DETECT_MAX = 1024;
/**
 * Smallest tile. The detector finds faces down to roughly a sixth of its input, so this sets the smallest
 * face found (about 45 px). A 12 MP photo takes about 200 tiles, a few seconds.
 */
const MIN_TILE = 256;

/**
 * Head boxes (padded face meshes) of every face in `image`, in its pixels: the whole image, then tiles
 * of half its short side, a quarter, … down to MIN_TILE, so small faces in group photos are found.
 * `onStep` reports progress and gives the UI a chance to paint between tiles.
 */
export async function detectFaces(
  image: ImageBitmap | HTMLCanvasElement, wasmBase: string, modelUrl: string,
  onStep?: (done: number, total: number) => void,
): Promise<Rect[]> {
  const fl = await loadFaceLandmarker(wasmBase, modelUrl);
  const W = image.width, H = image.height, short = Math.min(W, H);
  const tiles: Rect[] = [{ x: 0, y: 0, w: W, h: H }];
  for (let side = short / 2; side >= MIN_TILE; side /= 2) tiles.push(...faceTiles(W, H, side));
  const boxes: Rect[] = [];
  for (let i = 0; i < tiles.length; i++) {
    const t = tiles[i]!;
    const k = Math.min(1, DETECT_MAX / Math.max(t.w, t.h));
    const c = new OffscreenCanvas(Math.max(1, Math.round(t.w * k)), Math.max(1, Math.round(t.h * k)));
    const g = c.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(image, t.x, t.y, t.w, t.h, 0, 0, c.width, c.height);
    const res = fl.detect(g.getImageData(0, 0, c.width, c.height));
    for (const lm of res.faceLandmarks) boxes.push(padFaceBox(landmarkBox(lm, t), W, H));
    onStep?.(i + 1, tiles.length);
    await new Promise((r) => setTimeout(r, 0));
  }
  return mergeFaceBoxes(boxes);
}
