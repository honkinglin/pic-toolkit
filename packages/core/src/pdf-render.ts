/**
 * PDF → images with pdf.js (Apache-2.0), loaded on demand. Fonts, CMaps (needed for CJK text) and
 * image-codec WASM are self-hosted next to the site under `/pdfjs/<version>/`, never fetched from a CDN.
 */
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PDFDocumentProxy } from 'pdfjs-dist';

export type PdfOpenError = 'password' | 'wrong-password' | 'invalid';
export class PdfError extends Error {
  constructor(public reason: PdfOpenError, message: string) { super(message); this.name = 'PdfError'; }
}

export interface PdfPageSize { width: number; height: number } // PDF points (1/72 in), after page rotation
export interface OpenedPdf {
  pages: number;
  size(page: number): Promise<PdfPageSize>;
  /** Renders a 1-based page at `scale` (1 = 72 dpi) on a white background. */
  render(page: number, scale: number, signal?: AbortSignal): Promise<HTMLCanvasElement>;
  destroy(): void;
}

let assetsBase: string | undefined;
/** Where cmaps/, standard_fonts/, wasm/ and iccs/ are served. Default: `/pdfjs/<pdf.js version>/`. */
export const setPdfAssetsBase = (base: string) => { assetsBase = base.endsWith('/') ? base : `${base}/`; };

type PdfJs = typeof import('pdfjs-dist');
let lib: Promise<PdfJs> | undefined;
const pdfjs = () => (lib ??= import('pdfjs-dist').then((m) => {
  m.GlobalWorkerOptions.workerSrc = workerUrl;
  return m;
}));

/** Version of the bundled pdf.js (the asset folder name). */
export const pdfjsVersion = async () => (await pdfjs()).version;

export async function openPdf(data: ArrayBuffer, password?: string): Promise<OpenedPdf> {
  const m = await pdfjs();
  const base = assetsBase ?? `/pdfjs/${m.version}/`;
  let doc: PDFDocumentProxy;
  let task: ReturnType<PdfJs['getDocument']> | undefined;
  try {
    task = m.getDocument({
      data: new Uint8Array(data.slice(0)), // pdf.js transfers (detaches) the buffer; keep the caller's copy usable
      password,
      cMapUrl: `${base}cmaps/`,
      cMapPacked: true,
      standardFontDataUrl: `${base}standard_fonts/`,
      wasmUrl: `${base}wasm/`,
      iccUrl: `${base}iccs/`,
      enableXfa: false,
    });
    doc = await task.promise;
  } catch (e) {
    void task?.destroy();
    const err = e as { name?: string; code?: number; message?: string };
    if (err?.name === 'PasswordException') {
      throw new PdfError(err.code === m.PasswordResponses.INCORRECT_PASSWORD ? 'wrong-password' : 'password', err.message ?? 'Password required');
    }
    throw new PdfError('invalid', err?.message ?? String(e));
  }

  return {
    pages: doc.numPages,
    async size(n) {
      const page = await doc.getPage(n);
      const v = page.getViewport({ scale: 1 });
      return { width: v.width, height: v.height };
    },
    async render(n, scale, signal) {
      signal?.throwIfAborted();
      const page = await doc.getPage(n);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      const task = page.render({ canvas, canvasContext: canvas.getContext('2d')!, viewport, background: '#ffffff' });
      const onAbort = () => task.cancel();
      signal?.addEventListener('abort', onAbort, { once: true });
      try {
        await task.promise;
      } catch (e) {
        if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
        throw e;
      } finally {
        signal?.removeEventListener('abort', onAbort);
        page.cleanup();
      }
      return canvas;
    },
    destroy() { void task!.destroy(); },
  };
}

/**
 * Scale for rendering a page at `dpi`, shrunk if needed so the canvas stays within browser limits
 * (longest side and pixel count). Returns the scale and the resulting pixel size.
 */
export function pageRenderScale(size: PdfPageSize, dpi: number, maxSide = 8192, maxPixels = 40_000_000) {
  let scale = dpi / 72;
  scale = Math.min(scale, maxSide / Math.max(size.width, size.height));
  scale = Math.min(scale, Math.sqrt(maxPixels / (size.width * size.height)));
  return { scale, width: Math.max(1, Math.floor(size.width * scale)), height: Math.max(1, Math.floor(size.height * scale)), limited: scale < dpi / 72 - 1e-9 };
}

/** "report.pdf", page 3 of 120 → "report-p003". */
export function pageFileStem(pdfName: string, page: number, total: number): string {
  const stem = pdfName.replace(/\.pdf$/i, '') || 'page';
  return `${stem}-p${String(page).padStart(String(total).length, '0')}`;
}

/** Parse "1-3, 5, 8-" (1-based, inclusive) into sorted unique page numbers within 1..total. */
export function parsePageRange(input: string, total: number): number[] {
  const out = new Set<number>();
  for (const part of input.split(/[,，\s]+/).filter(Boolean)) {
    const m = part.match(/^(\d*)\s*[-–~]\s*(\d*)$/);
    if (m) {
      const a = m[1] ? +m[1] : 1, b = m[2] ? +m[2] : total;
      for (let p = Math.max(1, Math.min(a, b)); p <= Math.min(total, Math.max(a, b)); p++) out.add(p);
    } else if (/^\d+$/.test(part)) {
      const p = +part;
      if (p >= 1 && p <= total) out.add(p);
    }
  }
  return [...out].sort((x, y) => x - y);
}
