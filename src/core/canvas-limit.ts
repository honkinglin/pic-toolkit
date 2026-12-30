/**
 * How large a canvas this device can really draw on. Safari on iPhones leaves larger ones blank without an
 * error: 16.7 million pixels up to iOS 17, 67 million since, while their cameras take 24 and 48 million.
 */
export const SAFE_PIXELS = 16_777_216;

/** Sides of the squares tried, smallest first: 24 MP and 48 MP photos, the iOS 18 limit, the largest merge. */
const STEPS = [5000, 7072, 8192, 10_000];

type AnyCanvas = HTMLCanvasElement | OffscreenCanvas;

/** Whether a pixel drawn in the far corner of a side×side canvas can be read back. */
function canDraw(side: number): boolean {
  let c: AnyCanvas | undefined;
  try {
    c = typeof document === 'undefined' ? new OffscreenCanvas(side, side) : Object.assign(document.createElement('canvas'), { width: side, height: side });
    const g = c.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | null;
    if (!g) return false;
    g.fillRect(side - 1, side - 1, 1, 1);
    return g.getImageData(side - 1, side - 1, 1, 1).data[3] === 255;
  } catch {
    return false;
  } finally {
    if (c) c.width = c.height = 0; // free the memory now
  }
}

/** Finds the limit as far as needed, trying each step once. `test` stands in for the device in unit tests. */
export function limitFinder(test: (side: number) => boolean = canDraw) {
  let good = SAFE_PIXELS, next = 0;
  /** Most pixels that can be drawn, at least `pixels` if the device can; Infinity once every step worked. */
  return (pixels: number): number => {
    while (good < pixels && next < STEPS.length) {
      const side = STEPS[next]!;
      if (test(side)) { good = side * side; next++; } else next = Infinity;
    }
    return next === STEPS.length ? Infinity : good;
  };
}

/** Most pixels one canvas can hold here, looked up as far as `pixels`. */
export const canvasLimit = limitFinder();

export const fitsCanvas = (w: number, h: number) => w * h <= canvasLimit(w * h);

/** 1, or how much a w×h picture must shrink for one canvas. A little below the limit, so rounded sides stay inside. */
export function canvasScale(w: number, h: number, limit = canvasLimit(w * h)): number {
  return w * h <= limit ? 1 : Math.sqrt((limit * 0.99) / (w * h));
}
