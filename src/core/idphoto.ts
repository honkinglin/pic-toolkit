/**
 * ID photo helpers: size presets, auto-framing from a portrait matte, print-sheet layout and JPEG DPI.
 * Framing uses the person's silhouette (from background removal) instead of a face-detection model:
 * crown = first solid row, neck = narrowest row between the head and the wider shoulders.
 */

export type IdSpecId =
  | 'cn-1in' | 'cn-1in-small' | 'cn-1in-large' | 'cn-2in' | 'cn-2in-small' | 'cn-passport'
  | 'icao-35x45' | 'us-2x2' | 'ca-50x70' | 'jp-30x40'
  | 'web-295x413-200k' | 'web-295x413-100k' | 'web-us-visa';

export interface IdSpec {
  id: IdSpecId;
  /** `web`: digital photos for online forms, defined by pixels and file size. */
  group: 'cn' | 'intl' | 'web';
  widthMm: number;
  heightMm: number;
  /** Crown-to-chin height as a fraction of the photo height (centre of the official range). */
  head: number;
  /** Space above the crown as a fraction of the photo height. */
  top: number;
  /** Published limits in mm, where there are any (checked in idcheck.ts). */
  rules?: {
    /** Chin to top of the head. */
    headMm?: [number, number];
    /** Top of the head to the upper edge. */
    topMm?: [number, number];
    /** Eye line to the lower edge. */
    eyesMm?: [number, number];
    /** `headMm` combines several countries' figures: advice, not one authority's rule. */
    typical?: boolean;
  };
  /** Background the issuing authority expects, if it is strict about it. */
  bg?: string;
  /** File size the upload form accepts, in KB (1 KB = 1024 bytes, as those forms count). */
  kb?: { min?: number; max: number };
}

export const ID_DPI = 300;

const US_RULES: IdSpec['rules'] = { headMm: [25.4, 34.9], eyesMm: [28.6, 34.9] };

export const ID_SPECS: IdSpec[] = [
  { id: 'cn-1in', group: 'cn', widthMm: 25, heightMm: 35, head: 0.6, top: 0.1 },
  { id: 'cn-1in-small', group: 'cn', widthMm: 22, heightMm: 32, head: 0.6, top: 0.1 },
  { id: 'cn-1in-large', group: 'cn', widthMm: 33, heightMm: 48, head: 0.6, top: 0.1 },
  { id: 'cn-2in', group: 'cn', widthMm: 35, heightMm: 49, head: 0.58, top: 0.1 },
  { id: 'cn-2in-small', group: 'cn', widthMm: 35, heightMm: 45, head: 0.6, top: 0.1 },
  // Chinese passport / travel permits: 33×48 mm, head 28–33 mm, 3–5 mm above the crown, white background.
  // https://us.china-embassy.gov.cn/lsfw/zj/hzlxz/201903/t20190309_5098803.htm
  { id: 'cn-passport', group: 'cn', widthMm: 33, heightMm: 48, head: 0.635, top: 0.083, rules: { headMm: [28, 33], topMm: [3, 5] }, bg: '#ffffff' },
  // EU/UK/Schengen passports and visas: chin to crown 29–34 mm in the UK (gov.uk/photos-for-passports),
  // usually given as 32–36 mm for Schengen, so 32–34 mm suits both.
  { id: 'icao-35x45', group: 'intl', widthMm: 35, heightMm: 45, head: 0.733, top: 0.08, rules: { headMm: [32, 34], typical: true } },
  // US passport/visa: 2×2 in, head 1–1⅜ in, eyes 1⅛–1⅜ in from the bottom, white background.
  // The eyes sit 42–49% of the way down the head, so little space above it keeps them high enough.
  // https://travel.state.gov/content/travel/en/us-visas/visa-information-resources/photos/photo-composition-template.html
  { id: 'us-2x2', group: 'intl', widthMm: 50.8, heightMm: 50.8, head: 0.59, top: 0.085, rules: US_RULES, bg: '#ffffff' },
  // Canada passport: 50×70 mm, chin to crown 31–36 mm. https://www.canada.ca/passport-photos
  { id: 'ca-50x70', group: 'intl', widthMm: 50, heightMm: 70, head: 0.48, top: 0.16, rules: { headMm: [31, 36] } },
  // Japan visa: 30×40 mm (head ≈ 70% of height; no official head size found).
  { id: 'jp-30x40', group: 'intl', widthMm: 30, heightMm: 40, head: 0.7, top: 0.08 },
  // Online sign-ups. Rules differ by exam, province and year, so these are the common combinations
  // (the UI says to check the notice): 295×413 px (1 inch at 300 dpi) up to 200 KB, e.g. most teacher
  // certification sign-ups; 295×413 px at 20–100 KB, often cited for civil service exams.
  { id: 'web-295x413-200k', group: 'web', widthMm: 25, heightMm: 35, head: 0.6, top: 0.1, kb: { max: 200 } },
  { id: 'web-295x413-100k', group: 'web', widthMm: 25, heightMm: 35, head: 0.6, top: 0.1, kb: { min: 20, max: 100 } },
  // US visa (DS-160): square JPEG, 600–1200 px, at most 240 kB, white background.
  { id: 'web-us-visa', group: 'web', widthMm: 50.8, heightMm: 50.8, head: 0.59, top: 0.085, rules: US_RULES, bg: '#ffffff', kb: { max: 240 } },
];

export const mmToPx = (mm: number, dpi = ID_DPI) => Math.round((mm / 25.4) * dpi);
export const pxToMm = (px: number, dpi = ID_DPI) => (px / dpi) * 25.4;
export const specPixels = (s: Pick<IdSpec, 'widthMm' | 'heightMm'>, dpi = ID_DPI) => ({ width: mmToPx(s.widthMm, dpi), height: mmToPx(s.heightMm, dpi) });

import type { FacePoints } from './face';

export interface HeadBox {
  /** Crown (top of hair) and estimated chin, in mask pixels. */
  top: number;
  chin: number;
  /** Horizontal centre of the head. */
  cx: number;
  /** Widest point of the head (hair included). */
  width: number;
  /** False when the chin is a rough guess (no face found and no shoulders in the silhouette). */
  confident: boolean;
  /** Eye line, when a face was found. */
  eyes?: number;
}

/**
 * Locate the head in an alpha matte. `alpha(x, y)` returns 0–255; the mask is `w`×`h`.
 * Returns null if there is no clear foreground.
 */
export function findHead(alpha: (x: number, y: number) => number, w: number, h: number): HeadBox | null {
  const widths = new Float64Array(h), lefts = new Float64Array(h), rights = new Float64Array(h);
  for (let y = 0; y < h; y++) {
    let n = 0, l = -1, r = -1;
    for (let x = 0; x < w; x++) {
      if (alpha(x, y) >= 128) { n++; if (l < 0) l = x; r = x; }
    }
    widths[y] = n; lefts[y] = l; rights[y] = r;
  }
  // Light smoothing so stray hairs and noise don't decide anything.
  const sw = widths.map((_, y) => {
    let s = 0, c = 0;
    for (let k = -2; k <= 2; k++) if (y + k >= 0 && y + k < h) { s += widths[y + k]!; c++; }
    return s / c;
  });

  const minW = Math.max(2, w * 0.03);
  let top = -1;
  for (let y = 0; y < h; y++) if (sw[y]! >= minW) { top = y; break; }
  if (top < 0) return null;

  const pre = new Float64Array(h), suf = new Float64Array(h);
  for (let y = top, m = 0; y < h; y++) pre[y] = m = Math.max(m, sw[y]!);
  for (let y = h - 1, m = 0; y >= top; y--) suf[y] = m = Math.max(m, sw[y]!);

  // Neck: narrowest row relative to the head above it, with clearly wider shoulders below.
  let neck = -1, best = Infinity;
  for (let y = top + 2; y < h; y++) {
    const head = pre[y]!;
    if (head < minW * 1.5 || suf[y]! < head * 1.25 || sw[y]! > head * 0.9) continue;
    const score = sw[y]! / head;
    if (score < best - 0.02) { best = score; neck = y; }
  }

  let chin: number, width: number, confident = true;
  if (neck > 0 && neck - top <= 2.2 * pre[neck]!) {
    width = pre[neck]!;
    // Seen from the front, the silhouette is already about neck-wide at chin height (the jaw is above
    // it), so the chin is where the narrow "neck plateau" begins, not its narrowest row.
    let start = neck;
    while (start > top + 1 && sw[start - 1]! <= sw[neck]! * 1.12) start--;
    chin = start;
  } else {
    // No shoulders in frame (tight crop) or long hair hides the neck: assume typical head proportions.
    confident = false;
    let end = h;
    width = 0;
    for (let y = top; y < end; y++) { width = Math.max(width, sw[y]!); end = Math.min(h, top + Math.ceil(1.4 * width) + 1); }
    chin = Math.min(h - 1, top + 1.3 * width);
  }

  let cs = 0, cn = 0;
  for (let y = top; y <= chin; y++) if (lefts[y]! >= 0) { cs += (lefts[y]! + rights[y]!) / 2; cn++; }
  return { top, chin, cx: cn ? cs / cn : w / 2, width, confident };
}

/**
 * Head box from face landmarks (chin, eyes, face width) plus the matte for the crown (top of the hair).
 * The crown is searched only in the columns above the face, so props and background left in the matte
 * don't count. Units: `face` and `alpha` in the same pixel space (`w`×`h`).
 */
export function headFromFace(face: FacePoints, alpha: (x: number, y: number) => number, w: number, h: number): HeadBox {
  const faceH = Math.max(1, face.chin.y - face.forehead.y);
  const faceW = Math.max(1, face.right.x - face.left.x);
  const cx = (face.left.x + face.right.x) / 2;
  const x0 = Math.max(0, Math.floor(cx - faceW * 0.35)), x1 = Math.min(w - 1, Math.ceil(cx + faceW * 0.35));
  const band = x1 - x0 + 1;
  // Hair can't reach higher than ~0.9 face-mesh heights above the forehead point; the mesh top itself
  // is below the hairline, so the crown is at least a little above it.
  const yMin = Math.max(0, Math.floor(face.forehead.y - faceH * 0.9));
  const yMax = Math.min(h - 1, Math.max(yMin, Math.floor(face.forehead.y - faceH * 0.08)));
  let crown = -1;
  for (let y = yMin; y <= yMax && crown < 0; y++) {
    let n = 0;
    for (let x = x0; x <= x1; x++) if (alpha(x, y) >= 128) n++;
    if (n >= band * 0.2) crown = y;
  }
  if (crown < 0) crown = Math.max(0, face.forehead.y - faceH * 0.3); // bald, hat-less matte gap, or no matte
  return {
    top: crown,
    chin: face.chin.y,
    cx,
    width: faceW,
    confident: true,
    eyes: (face.eyeL.y + face.eyeR.y) / 2,
  };
}

/** `p` turned by `deg` (clockwise on screen) around `c`: from the picture to the straightened picture. */
export function turnPoint<P extends { x: number; y: number }>(p: P, c: { x: number; y: number }, deg: number): { x: number; y: number } {
  const a = (deg * Math.PI) / 180, dx = p.x - c.x, dy = p.y - c.y;
  return { x: c.x + dx * Math.cos(a) - dy * Math.sin(a), y: c.y + dx * Math.sin(a) + dy * Math.cos(a) };
}

export interface CropRect { x: number; y: number; width: number; height: number }

/** Crop rectangle (source pixels, may extend past the image) that frames `head` for `spec`. */
export function frameHead(head: HeadBox, spec: Pick<IdSpec, 'widthMm' | 'heightMm' | 'head' | 'top'>): CropRect {
  const height = Math.max(1, head.chin - head.top) / spec.head;
  const width = height * (spec.widthMm / spec.heightMm);
  return { x: head.cx - width / 2, y: head.top - spec.top * height, width, height };
}

/** Apply user zoom (>1 = person larger) and pan (source px) around the crop centre. */
export function adjustCrop(base: CropRect, zoom: number, dx: number, dy: number): CropRect {
  const width = base.width / zoom, height = base.height / zoom;
  return { x: base.x + base.width / 2 + dx - width / 2, y: base.y + base.height / 2 + dy - height / 2, width, height };
}

export interface SheetLayout {
  width: number; height: number;
  cols: number; rows: number;
  /** Top-left corner of each photo. */
  slots: { x: number; y: number }[];
}

/**
 * Grid as many photos as fit on a sheet, trying both sheet orientations.
 * All sizes in pixels; `gap` between photos, `margin` around the edge.
 */
export function layoutSheet(photo: { width: number; height: number }, sheet: { width: number; height: number }, gap: number, margin: number): SheetLayout {
  const fit = (sw: number, sh: number) => {
    const cols = Math.max(0, Math.floor((sw - 2 * margin + gap) / (photo.width + gap)));
    const rows = Math.max(0, Math.floor((sh - 2 * margin + gap) / (photo.height + gap)));
    return { sw, sh, cols, rows };
  };
  const a = fit(sheet.width, sheet.height), b = fit(sheet.height, sheet.width);
  const pick = b.cols * b.rows > a.cols * a.rows ? b : a;
  const gw = pick.cols * photo.width + Math.max(0, pick.cols - 1) * gap;
  const gh = pick.rows * photo.height + Math.max(0, pick.rows - 1) * gap;
  const x0 = Math.round((pick.sw - gw) / 2), y0 = Math.round((pick.sh - gh) / 2);
  const slots: { x: number; y: number }[] = [];
  for (let r = 0; r < pick.rows; r++) for (let c = 0; c < pick.cols; c++) slots.push({ x: x0 + c * (photo.width + gap), y: y0 + r * (photo.height + gap) });
  return { width: pick.sw, height: pick.sh, cols: pick.cols, rows: pick.rows, slots };
}

type Size = { width: number; height: number };
export interface MixedSlot { x: number; y: number; photo: 0 | 1 }
export interface MixedLayout { width: number; height: number; slots: MixedSlot[]; counts: [number, number] }

/**
 * Two photo sizes on one sheet: rows (or columns) of the first size, then of the second, so straight cuts
 * separate them. Of all splits and sheet orientations, the one with the most of the scarcer size wins,
 * then the most paper used. `null` if the two don't fit together.
 */
export function layoutMixed(photos: [Size, Size], sheet: Size, gap: number, margin: number): MixedLayout | null {
  let best: (MixedLayout & { score: [number, number] }) | null = null;
  const turn = (s: Size): Size => ({ width: s.height, height: s.width });
  /** Rows on a sheet; `flip`: everything is given mirrored at the diagonal, which makes columns. */
  const rows = ([a, b]: [Size, Size], s: Size, flip: boolean) => {
    const per = (p: Size) => Math.floor((s.width - 2 * margin + gap) / (p.width + gap));
    const na = per(a), nb = per(b), space = s.height - 2 * margin + gap;
    if (na < 1 || nb < 1) return;
    for (let ra = 1; ; ra++) {
      const rb = Math.floor((space - ra * (a.height + gap)) / (b.height + gap));
      if (rb < 1) return;
      const counts: [number, number] = [na * ra, nb * rb];
      const score: [number, number] = [Math.min(...counts), counts[0] * a.width * a.height + counts[1] * b.width * b.height];
      if (best && (score[0] < best.score[0] || (score[0] === best.score[0] && score[1] <= best.score[1]))) continue;
      const slots: MixedSlot[] = [];
      let y = Math.round((s.height - ra * (a.height + gap) - rb * (b.height + gap) + gap) / 2);
      for (const [photo, p, n, r] of [[0, a, na, ra], [1, b, nb, rb]] as const) {
        const x0 = Math.round((s.width - n * (p.width + gap) + gap) / 2);
        for (let i = 0; i < r; i++, y += p.height + gap) {
          for (let c = 0; c < n; c++) { const x = x0 + c * (p.width + gap); slots.push(flip ? { x: y, y: x, photo } : { x, y, photo }); }
        }
      }
      const { width, height } = flip ? turn(s) : s;
      best = { width, height, slots, counts, score };
    }
  };
  for (const s of [sheet, turn(sheet)]) {
    rows(photos, s, false);
    rows([turn(photos[0]), turn(photos[1])], turn(s), true);
  }
  if (!best) return null;
  const { width, height, slots, counts } = best as MixedLayout;
  return { width, height, slots, counts };
}

export type CutStyle = 'lines' | 'marks' | 'none';

/**
 * Line segments [x1, y1, x2, y2] that show where to cut a photo out: its outline, or short marks that
 * stand off its corners and leave the edge itself free.
 */
export function cutLines(s: { x: number; y: number }, p: Size, style: CutStyle, len: number): [number, number, number, number][] {
  const { x, y } = s, r = x + p.width, b = y + p.height;
  if (style === 'none') return [];
  if (style === 'lines') return [[x, y, r, y], [r, y, r, b], [r, b, x, b], [x, b, x, y]];
  const off = len * 0.25;
  return [x, r].flatMap((cx) => [y, b].flatMap((cy): [number, number, number, number][] => {
    const dx = cx === x ? -1 : 1, dy = cy === y ? -1 : 1;
    return [[cx + dx * off, cy, cx + dx * len, cy], [cx, cy + dy * off, cx, cy + dy * len]];
  }));
}

export type SheetId = '5in' | '6in' | '7in' | 'a4';
export const SHEETS: Record<SheetId, { widthMm: number; heightMm: number }> = {
  // Photo paper, named by its long side as Chinese print shops do.
  '5in': { widthMm: 127, heightMm: 88.9 }, // 3.5×5 in
  '6in': { widthMm: 152.4, heightMm: 101.6 }, // 4×6 in
  '7in': { widthMm: 177.8, heightMm: 127 }, // 5×7 in
  a4: { widthMm: 210, heightMm: 297 },
};

/**
 * Set the JFIF density of a JPEG to `dpi` (print shops and upload forms read it). Returns a copy;
 * inserts an APP0 segment if the file has none.
 */
export function setJpegDpi(jpeg: Uint8Array, dpi: number): Uint8Array {
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new Error('Not a JPEG');
  const d = Math.max(1, Math.min(65535, Math.round(dpi)));
  const isJfif = jpeg[2] === 0xff && jpeg[3] === 0xe0 && String.fromCharCode(...jpeg.subarray(6, 10)) === 'JFIF' && jpeg[10] === 0;
  if (isJfif) {
    const out = jpeg.slice();
    out[13] = 1; // units: dots per inch
    out[14] = d >> 8; out[15] = d & 255;
    out[16] = d >> 8; out[17] = d & 255;
    return out;
  }
  const app0 = Uint8Array.of(0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 1, d >> 8, d & 255, d >> 8, d & 255, 0, 0);
  const out = new Uint8Array(jpeg.length + app0.length);
  out.set(jpeg.subarray(0, 2)); out.set(app0, 2); out.set(jpeg.subarray(2), 2 + app0.length);
  return out;
}

export interface SizedJpeg<T> {
  data: T;
  /** Quality used, 0–1. */
  quality: number;
  /** `small`: under the minimum even at the best quality; `big`: over the maximum even at the lowest. */
  fit: 'ok' | 'small' | 'big';
}

/**
 * Encode a photo of fixed pixel size (the form dictates it) into a byte range: the highest quality
 * under `maxBytes`, never below `minQuality`. Nothing is padded to reach `minBytes`; if even the best
 * quality is smaller, the result says so. Pure: the encoder is injected.
 */
export async function fitJpegBytes<T extends { byteLength: number }>(
  encode: (quality: number) => Promise<T>,
  { minBytes = 0, maxBytes, minQuality = 0.3, maxQuality = 0.95 }: { minBytes?: number; maxBytes: number; minQuality?: number; maxQuality?: number },
): Promise<SizedJpeg<T>> {
  const top = await encode(maxQuality);
  if (top.byteLength <= maxBytes) {
    if (top.byteLength >= minBytes) return { data: top, quality: maxQuality, fit: 'ok' };
    const best = await encode(1);
    return { data: best, quality: 1, fit: best.byteLength >= minBytes && best.byteLength <= maxBytes ? 'ok' : 'small' };
  }
  let lo = Math.round(minQuality * 100), hi = Math.round(maxQuality * 100);
  const low = await encode(lo / 100);
  if (low.byteLength > maxBytes) return { data: low, quality: lo / 100, fit: 'big' };
  let best = low;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    const r = await encode(mid / 100);
    if (r.byteLength <= maxBytes) { lo = mid; best = r; } else hi = mid;
  }
  return { data: best, quality: lo / 100, fit: best.byteLength >= minBytes ? 'ok' : 'small' };
}
