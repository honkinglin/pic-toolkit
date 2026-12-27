/** Image → PDF: page layout (pure), EXIF orientation sniffing (pure) and document assembly (pdf-lib). */
export type PageSize = 'a4' | 'letter' | 'fit';
export type PageOrientation = 'auto' | 'portrait' | 'landscape';

export interface PdfOptions { size: PageSize; orientation: PageOrientation; marginMm: number }
export interface PageLayout { pageW: number; pageH: number; x: number; y: number; w: number; h: number }
export interface PdfPage { bytes: Uint8Array; kind: 'jpg' | 'png'; width: number; height: number }

/** Portrait sizes in PDF points (1/72 in). */
export const PAGE_SIZES: Record<Exclude<PageSize, 'fit'>, [number, number]> = {
  a4: [595.28, 841.89],
  letter: [612, 792],
};
const PT_PER_MM = 72 / 25.4;
/** "Fit image" pages treat pixels as 96 dpi. */
const PT_PER_PX = 0.75;

export function pageLayout(imgW: number, imgH: number, o: PdfOptions): PageLayout {
  const m = Math.max(0, o.marginMm) * PT_PER_MM;
  if (o.size === 'fit') {
    const w = imgW * PT_PER_PX, h = imgH * PT_PER_PX;
    return { pageW: w + 2 * m, pageH: h + 2 * m, x: m, y: m, w, h };
  }
  let [pw, ph] = PAGE_SIZES[o.size];
  const landscape = o.orientation === 'landscape' || (o.orientation === 'auto' && imgW > imgH);
  if (landscape) [pw, ph] = [ph, pw];
  const k = Math.min((pw - 2 * m) / imgW, (ph - 2 * m) / imgH);
  const w = imgW * k, h = imgH * k;
  return { pageW: pw, pageH: ph, x: (pw - w) / 2, y: (ph - h) / 2, w, h };
}

/**
 * EXIF orientation (1–8) of a JPEG, 1 if absent. Embedding a JPEG in a PDF ignores EXIF,
 * so phone photos with orientation ≠ 1 must be re-encoded upright first.
 */
export function jpegOrientation(b: Uint8Array): number {
  if (b[0] !== 0xff || b[1] !== 0xd8) return 1;
  let p = 2;
  while (p + 4 < b.length) {
    if (b[p] !== 0xff) return 1;
    const marker = b[p + 1]!;
    const len = (b[p + 2]! << 8) | b[p + 3]!;
    if (marker === 0xda) return 1; // start of scan: no more metadata
    if (marker === 0xe1 && b[p + 4] === 0x45 && b[p + 5] === 0x78 && b[p + 6] === 0x69 && b[p + 7] === 0x66) {
      const t = p + 10; // TIFF header
      const le = b[t] === 0x49;
      const r16 = (o: number) => (le ? b[o]! | (b[o + 1]! << 8) : (b[o]! << 8) | b[o + 1]!);
      const r32 = (o: number) => (le ? (r16(o) | (r16(o + 2) << 16)) >>> 0 : ((r16(o) << 16) | r16(o + 2)) >>> 0);
      const ifd = t + r32(t + 4);
      if (ifd + 2 > b.length) return 1;
      const n = r16(ifd);
      for (let i = 0; i < n; i++) {
        const e = ifd + 2 + i * 12;
        if (e + 10 > b.length) break;
        if (r16(e) === 0x0112) { const v = r16(e + 8); return v >= 1 && v <= 8 ? v : 1; }
      }
      return 1;
    }
    p += 2 + len;
  }
  return 1;
}

export async function buildPdf(pages: PdfPage[], o: PdfOptions, title = 'Images'): Promise<Uint8Array> {
  const { PDFDocument } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  doc.setCreator('PicToolkit');
  doc.setProducer('PicToolkit');
  for (const p of pages) {
    const img = p.kind === 'jpg' ? await doc.embedJpg(p.bytes) : await doc.embedPng(p.bytes);
    const L = pageLayout(p.width, p.height, o);
    doc.addPage([L.pageW, L.pageH]).drawImage(img, { x: L.x, y: L.y, width: L.w, height: L.h });
  }
  return doc.save();
}

/** One JPEG filling a page of its own physical size at `dpi`, for prints that must come out true to size. */
export async function sheetPdf(jpeg: Uint8Array, width: number, height: number, dpi: number, title: string): Promise<Uint8Array> {
  const { PDFDocument, PrintScaling } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  doc.setCreator('PicToolkit');
  doc.setProducer('PicToolkit');
  // Ask viewers not to "fit to page" by default, which would shrink the photos.
  doc.catalog.getOrCreateViewerPreferences().setPrintScaling(PrintScaling.None);
  const w = (width / dpi) * 72, h = (height / dpi) * 72;
  doc.addPage([w, h]).drawImage(await doc.embedJpg(jpeg), { x: 0, y: 0, width: w, height: h });
  return doc.save();
}
