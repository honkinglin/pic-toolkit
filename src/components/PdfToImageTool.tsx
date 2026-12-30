import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Download, FileText, KeyRound, Loader2, RefreshCw, ShieldCheck, SlidersHorizontal, Square } from 'lucide-react';
import {
  canvasLimit, encodeBitmap, isAbort, makeZip, openPdf, pageFileStem, pageRenderScale, parsePageRange, PdfError,
  type OpenedPdf, type PdfPageSize,
} from '@core';
import Dropzone from './Dropzone';
import { useAnnounce } from '../lib/announce';
import { saveBlob } from '../lib/download';
import type { Dict } from '../i18n';

type Fmt = 'png' | 'jpeg' | 'webp';
const FORMATS: [Fmt, string][] = [['png', 'PNG'], ['jpeg', 'JPG'], ['webp', 'WebP']];
const EXT: Record<Fmt, string> = { png: 'png', jpeg: 'jpg', webp: 'webp' };
const DPIS = [72, 150, 300];
const THUMB_W = 160;


/** Renders one page thumbnail the first time it scrolls into view. */
function Thumb({ pdf, page, label }: { pdf: OpenedPdf; page: number; label: string }) {
  const host = useRef<HTMLDivElement>(null);
  const [ratio, setRatio] = useState(1.414);
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let done = false;
    const ac = new AbortController();
    const io = new IntersectionObserver(async ([e]) => {
      if (!e?.isIntersecting || done) return;
      done = true;
      io.disconnect();
      try {
        const size = await pdf.size(page);
        setRatio(size.height / size.width);
        const c = await pdf.render(page, (THUMB_W * Math.min(2, devicePixelRatio || 1)) / size.width, ac.signal);
        c.setAttribute('aria-label', label);
        el.replaceChildren(c);
      } catch { /* cancelled or unreadable page: keep the placeholder */ }
    }, { rootMargin: '300px' });
    io.observe(el);
    return () => { io.disconnect(); ac.abort(); };
  }, [pdf, page, label]);
  return <div className="pg-sheet" ref={host} style={{ aspectRatio: `1 / ${ratio}` }}><Loader2 className="spin" size={16} /></div>;
}

/** What this device can draw on one canvas, up to the usual cap. */
const maxPixels = (s: { width: number; height: number }, dpi: number) => {
  const { width, height } = pageRenderScale(s, dpi);
  return Math.min(40_000_000, canvasLimit(width * height));
};

export default function PdfToImageTool({ ui }: { ui: Dict['ui'] }) {
  const [file, setFile] = useState<File | null>(null);
  const [pdf, setPdf] = useState<OpenedPdf | null>(null);
  const [first, setFirst] = useState<PdfPageSize | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [range, setRange] = useState('');
  const [needPw, setNeedPw] = useState<'' | 'password' | 'wrong-password'>('');
  const [pw, setPw] = useState('');
  const [error, setError] = useState('');
  const [opening, setOpening] = useState(false);
  const [fmt, setFmt] = useState<Fmt>('png');
  const [dpi, setDpi] = useState(150);
  const [quality, setQuality] = useState(90);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  useAnnounce(!!progress, ui.rendering, ''); // ends in a download, which the browser reports
  const abort = useRef<AbortController | null>(null);

  useEffect(() => () => pdf?.destroy(), [pdf]);

  const open = async (f: File, password?: string) => {
    setOpening(true);
    setError('');
    try {
      const doc = await openPdf(await f.arrayBuffer(), password);
      setPdf(doc);
      setFirst(await doc.size(1));
      setSelected(new Set(Array.from({ length: doc.pages }, (_, i) => i + 1)));
      setNeedPw('');
      setPw('');
    } catch (e) {
      if (e instanceof PdfError && e.reason !== 'invalid') setNeedPw(e.reason);
      else { setError(ui.pdfInvalid); setFile(null); }
    } finally {
      setOpening(false);
    }
  };
  const pick = (files: File[]) => { const f = files[0]; if (!f) return; setFile(f); void open(f); };
  const reset = () => { abort.current?.abort(); pdf?.destroy(); setPdf(null); setFile(null); setNeedPw(''); setError(''); setRange(''); };

  const pages = pdf?.pages ?? 0;
  const toggle = (n: number) => setSelected((s) => { const x = new Set(s); x.has(n) ? x.delete(n) : x.add(n); return x; });
  const chosen = useMemo(() => [...selected].sort((a, b) => a - b), [selected]);
  const est = first ? pageRenderScale(first, dpi, undefined, maxPixels(first, dpi)) : null;

  /** Renders a page on the main thread and hands its pixels to a worker; resolves once encoded. */
  const startPage = async (n: number, signal: AbortSignal) => {
    const size = await pdf!.size(n);
    const canvas = await pdf!.render(n, pageRenderScale(size, dpi, undefined, maxPixels(size, dpi)).scale, signal);
    const bitmap = await createImageBitmap(canvas);
    canvas.width = canvas.height = 0; // free the backing store now, big pages add up
    const name = `${pageFileStem(file!.name, n, pages)}.${EXT[fmt]}`;
    const blob = encodeBitmap(bitmap, { format: fmt, quality: quality / 100, optimize: false, signal });
    return { name, blob };
  };

  const run = async (list: number[]) => {
    if (!list.length) return;
    const ac = new AbortController();
    abort.current = ac;
    setProgress({ done: 0, total: list.length });
    const tick = () => setProgress((p) => p && { ...p, done: p.done + 1 });
    try {
      // Render page n+1 while workers encode page n; keep at most 2 encodes in flight to bound memory.
      const jobs: Promise<{ name: string; blob: Blob }>[] = [];
      for (const n of list) {
        const { name, blob } = await startPage(n, ac.signal);
        const job = blob.then((b) => { tick(); return { name, blob: b }; });
        job.catch(() => {}); // surfaced by Promise.all below; avoid an "unhandled rejection" meanwhile
        jobs.push(job);
        if (jobs.length >= 2) await jobs[jobs.length - 2];
      }
      const outs = await Promise.all(jobs);
      if (outs.length === 1) saveBlob(outs[0]!.blob, outs[0]!.name);
      else {
        const files = await Promise.all(outs.map(async (o) => ({ name: o.name, data: new Uint8Array(await o.blob.arrayBuffer()) })));
        saveBlob(makeZip(files), `${file!.name.replace(/\.pdf$/i, '')}-images.zip`);
      }
    } catch (e) {
      // Cancelled, or the PDF was closed mid-export ("Change PDF"): nothing to report.
      if (!isAbort(e) && !ac.signal.aborted) { console.error(e); setError(String((e as Error)?.message ?? e)); }
    } finally {
      setProgress(null);
      abort.current = null;
    }
  };

  if (!file) return <>{error && <p className="err" role="alert">{error}</p>}<Dropzone onFiles={pick} ui={ui} kind="pdf" multiple={false} /></>;

  if (!pdf) {
    return (
      <div className="pw-card">
        {needPw ? (
          <form onSubmit={(e) => { e.preventDefault(); void open(file, pw); }}>
            <KeyRound size={28} />
            <h2>{ui.pdfPassword}</h2>
            <p className="muted">{file.name}</p>
            <input type="password" autoFocus autoComplete="off" value={pw} onChange={(e) => setPw(e.target.value)} aria-label={ui.pdfPassword} aria-invalid={needPw === 'wrong-password'} />
            {needPw === 'wrong-password' && <p className="err" role="alert">{ui.pdfWrongPassword}</p>}
            <button className="btn primary wide" disabled={!pw || opening}>{opening && <Loader2 className="spin" size={16} />}{ui.openPdf}</button>
            <p className="priv"><ShieldCheck size={15} />{ui.pdfPasswordHint}</p>
            <button type="button" className="btn ghost" onClick={reset}>{ui.changePdf}</button>
          </form>
        ) : <p className="engine"><Loader2 className="spin" size={16} />{ui.rendering}</p>}
      </div>
    );
  }

  const busy = !!progress;
  return (
    <div className="work">
      <div className="col">
        <div className="pg-bar">
          <span className="pg-file"><FileText size={16} /><b title={file.name}>{file.name}</b></span>
          <span className="engine">{ui.pdfPages.replace('{n}', String(pages))} · {ui.pdfSelected.replace('{k}', String(selected.size))}</span>
          <span className="pg-sel">
            <button type="button" className="btn ghost sm" onClick={() => setSelected(new Set(Array.from({ length: pages }, (_, i) => i + 1)))}>{ui.selectAll}</button>
            <button type="button" className="btn ghost sm" onClick={() => setSelected(new Set())}>{ui.selectNone}</button>
            <form className="pg-range" onSubmit={(e) => { e.preventDefault(); const p = parsePageRange(range, pages); if (p.length) setSelected(new Set(p)); }}>
              <input value={range} onChange={(e) => setRange(e.target.value)} placeholder={ui.pageRange} aria-label={ui.pageRange} />
              <button className="btn sm">{ui.applyRange}</button>
            </form>
          </span>
        </div>
        <ul className="pg-grid">
          {Array.from({ length: pages }, (_, i) => i + 1).map((n) => {
            const on = selected.has(n);
            const label = ui.page.replace('{n}', String(n));
            return (
              <li key={n} className={on ? 'on' : ''}>
                <button type="button" className="pg-pick" aria-pressed={on} aria-label={label} onClick={() => toggle(n)}>
                  <Thumb pdf={pdf} page={n} label={label} />
                  <span className="pg-check" aria-hidden>{on && <Check size={13} strokeWidth={3} />}</span>
                </button>
                <span className="pg-foot">
                  <span>{n}</span>
                  <button type="button" className="iconbtn" disabled={busy} title={ui.downloadPage} aria-label={`${ui.downloadPage} ${n}`} onClick={() => void run([n])}><Download size={14} /></button>
                </span>
              </li>
            );
          })}
        </ul>
      </div>

      <aside className="panel" aria-label={ui.settings}>
        <h2><SlidersHorizontal size={17} />{ui.settings}</h2>
        <div className="field">
          <span className="lbl" id="pf">{ui.format}</span>
          <div className="seg" role="radiogroup" aria-labelledby="pf">
            {FORMATS.map(([f, l]) => <button key={f} type="button" role="radio" aria-checked={fmt === f} onClick={() => setFmt(f)}>{l}</button>)}
          </div>
        </div>
        {fmt !== 'png' && (
          <div className="field">
            <label htmlFor="pq2">{ui.quality}<output>{quality}</output></label>
            <input id="pq2" type="range" min={1} max={100} value={quality} onChange={(e) => setQuality(+e.target.value)} />
          </div>
        )}
        <div className="field">
          <span className="lbl" id="pr">{ui.resolution}</span>
          <div className="seg" role="radiogroup" aria-labelledby="pr">
            {DPIS.map((d) => <button key={d} type="button" role="radio" aria-checked={dpi === d} onClick={() => setDpi(d)}>{d} DPI</button>)}
          </div>
          {est && <p className="hint">{ui.pagePx.replace('{w}', String(est.width)).replace('{h}', String(est.height))}{est.limited ? ` ${ui.pageLimited}` : ''}</p>}
        </div>
        {busy ? (
          <div className="runrow">
            <button className="btn primary wide" disabled><Loader2 className="spin" size={18} />{ui.rendering} {progress!.done}/{progress!.total}</button>
            <button className="btn" onClick={() => abort.current?.abort()}><Square size={14} fill="currentColor" />{ui.cancel}</button>
          </div>
        ) : (
          <button className="btn primary wide" disabled={!selected.size} onClick={() => void run(chosen)}>
            <Download size={17} />{selected.size ? ui.downloadPages.replace('{k}', String(selected.size)) : ui.pickPages}
          </button>
        )}
        {busy && <div className="bar-progress" role="progressbar" aria-label={ui.processing} aria-valuemin={0} aria-valuemax={progress!.total} aria-valuenow={progress!.done}><i style={{ width: `${(progress!.done / progress!.total) * 100}%` }} /></div>}
        {error && <p className="err" role="alert">{error}</p>}
        <button className="btn ghost" onClick={reset}><RefreshCw size={15} />{ui.changePdf}</button>
        <p className="priv"><ShieldCheck size={16} />{ui.privacyNote}</p>
      </aside>
    </div>
  );
}
