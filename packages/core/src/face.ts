/**
 * Face landmarks with MediaPipe Face Landmarker (Apache-2.0), loaded on demand. The runtime WASM and
 * the model are served by the site itself (see apps/web/astro.config.mjs), never from Google's CDN.
 */
import type { FaceLandmarker } from '@mediapipe/tasks-vision';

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

/** Load once. `wasmBase` holds vision_wasm_internal.{js,wasm}; `modelUrl` is face_landmarker.task. */
export function loadFaceLandmarker(wasmBase: string, modelUrl: string): Promise<FaceLandmarker> {
  landmarker ??= (async () => {
    const { FaceLandmarker, FilesetResolver } = await import('@mediapipe/tasks-vision');
    const fileset = await FilesetResolver.forVisionTasks(wasmBase);
    return FaceLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: modelUrl, delegate: 'CPU' },
      runningMode: 'IMAGE',
      numFaces: 3,
    });
  })();
  landmarker.catch(() => { landmarker = undefined; }); // allow a retry after a failed download
  return landmarker;
}

/** Detect faces; returns the largest one (by face width) in pixels of `image`, or null. */
export async function detectFace(image: ImageBitmap | HTMLCanvasElement, wasmBase: string, modelUrl: string): Promise<{ face: FacePoints; count: number } | null> {
  const fl = await loadFaceLandmarker(wasmBase, modelUrl);
  const res = fl.detect(image);
  const faces = res.faceLandmarks.map((lm) => faceFromLandmarks(lm, image.width, image.height));
  if (!faces.length) return null;
  faces.sort((a, b) => (b.right.x - b.left.x) - (a.right.x - a.left.x));
  return { face: faces[0]!, count: faces.length };
}
