import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Download, Eye, Loader2, RefreshCw, RotateCcw, ShieldCheck, SlidersHorizontal, Undo2 } from 'lucide-react';
import {
  contextBox, encodeBitmap, IDENTITY, Inpainter, INPAINT_MODEL_MB, loadImage, maskBounds, orientToCanvas, replaceExtension, scaleBox,
  type Box, type LoadedImage, type StillFormat,
} from '@core';
import Dropzone from './Dropzone';
import { saveBlob } from '../lib/download';
import { useEngine } from '../lib/useEngine';
import type { Dict } from '../i18n';

type Fmt = Exclude<StillFormat, 'avif'>;
type Phase = 'idle' | 'working' | 'error';
const FORMATS: [Fmt, string][] = [['png', 'PNG'], ['jpeg', 'JPG'], ['webp', 'WebP']];
const PREVIEW_MAX = 1600;
/** Paint colour (shown at half opacity by CSS); only its alpha matters for the mask. */
const PAINT = '#ff3b5c';
const MAX_UNDO = 20;

const formatOf = (f: File): Fmt => (f.type === 'image/jpeg' ? 'jpeg' : f.type === 'image/webp' ? 'webp' : 'png');
const mb = (n: number) => (n / 1048576).toFixed(0);
const fmt = (s: string, vars: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));

export default function EraseTool({ ui }: { ui: Dict['ui'] }) {
  const [file, setFile] = useState<File | null>(null);
  const [img, setImg] = useState<LoadedImage | null>(null);
  const [brush, setBrush] = useState(36);
  const [format, setFormat] = useState<Fmt>('png');
  const [quality, setQuality] = useState(92);
  const [phase, setPhase] = useState<Phase>('idle');
  const [model, setModel] = useState<{ ready: boolean; failed: boolean; loaded: number; total: number }>({ ready: false, failed: false, loaded: 0, total: 0 });
  const [undos, setUndos] = useState(0);
  const [edits, setEdits] = useState(0);
  const [compare, setCompare] = useState(false);
  const [busy, setBusy] = useState(false);
  const view = useRef<HTMLCanvasElement>(null);
  const paint = useRef<HTMLCanvasElement>(null);
  const cursor = useRef<HTMLDivElement>(null);
  const work = useRef<HTMLCanvasElement | null>(null);
  const history = useRef<{ box: Box; before: ImageData }[]>([]);
  const stroke = useRef<{ x: number; y: number } | null>(null);
  const engine = useRef<Inpainter | null>(null);
  const loading = useRef<Promise<void> | null>(null);
  useEngine(format);

  const base = useMemo(() => (img ? orientToCanvas(img, IDENTITY) : null), [img]);
  const W = base?.width ?? 0, H = base?.height ?? 0;
  const scale = base ? Math.min(1, PREVIEW_MAX / Math.max(W, H)) : 1;

  useEffect(() => () => img?.close(), [img]);
  useEffect(() => () => engine.current?.dispose(), []);

  /** Start (or reuse) the model download. Painting works meanwhile; the first erase waits for it. */
  const loadModel = () => {
    if (loading.current) return loading.current;
    engine.current ??= new Inpainter();
    setModel((m) => ({ ...m, failed: false }));
    loading.current = engine.current.load((loaded, total) => setModel((m) => ({ ...m, loaded, total })))
      .then(() => setModel((m) => ({ ...m, ready: true })))
      .catch((e) => {
        console.error(e);
        // A failed load leaves the worker in an unknown state: start over on retry.
        engine.current?.dispose(); engine.current = null; loading.current = null;
        setModel((m) => ({ ...m, failed: true }));
        throw e;
      });
    return loading.current;
  };

  const redraw = (original = false) => {
    const c = view.current, src = original ? base : work.current;
    if (!c || !src) return;
    const g = c.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(src, 0, 0, c.width, c.height);
  };

  // New image: fresh working copy, preview and paint layers at preview size.
  useEffect(() => {
    if (!base || !view.current || !paint.current) return;
    const w = document.createElement('canvas');
    w.width = W; w.height = H;
    w.getContext('2d', { willReadFrequently: true })!.drawImage(base, 0, 0);
    work.current = w;
    history.current = []; setUndos(0); setEdits(0);
    for (const c of [view.current, paint.current]) { c.width = Math.round(W * scale); c.height = Math.round(H * scale); }
    redraw();
  }, [base]); // eslint-disable-line

  useEffect(() => { redraw(compare); }, [compare]); // eslint-disable-line

  const pick = async (files: File[]) => {
    const f = files[0]!;
    setImg(await loadImage(f));
    setFile(f); setFormat(formatOf(f)); setPhase('idle');
    void loadModel().catch(() => undefined);
  };

  /** Pointer position in paint-canvas pixels, and the brush diameter there. */
  const toPaint = (e: React.PointerEvent) => {
    const c = paint.current!, b = c.getBoundingClientRect();
    const k = c.width / b.width;
    return { x: (e.clientX - b.left) * k, y: (e.clientY - b.top) * k, r: (brush * k) / 2 };
  };

  const moveCursor = (e: React.PointerEvent) => {
    const el = cursor.current, stage = e.currentTarget.getBoundingClientRect();
    if (!el) return;
    el.style.width = el.style.height = `${brush}px`;
    el.style.transform = `translate(${e.clientX - stage.left - brush / 2}px, ${e.clientY - stage.top - brush / 2}px)`;
    el.style.opacity = '1';
  };

  const onDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || phase === 'working') return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = toPaint(e), g = paint.current!.getContext('2d')!;
    g.fillStyle = PAINT;
    g.beginPath(); g.arc(p.x, p.y, p.r, 0, Math.PI * 2); g.fill();
    stroke.current = p;
  };
  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    moveCursor(e);
    const s = stroke.current;
    if (!s) return;
    const p = toPaint(e), g = paint.current!.getContext('2d')!;
    g.strokeStyle = PAINT; g.lineWidth = p.r * 2; g.lineCap = g.lineJoin = 'round';
    g.beginPath(); g.moveTo(s.x, s.y); g.lineTo(p.x, p.y); g.stroke();
    stroke.current = p;
  };
  const onUp = () => {
    if (!stroke.current) return;
    stroke.current = null;
    void erase();
  };

  const clearPaint = () => { const c = paint.current; c?.getContext('2d')!.clearRect(0, 0, c.width, c.height); };

  const erase = async () => {
    const pc = paint.current, w = work.current;
    if (!pc || !w) return;
    const marks = maskBounds(pc.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, pc.width, pc.height).data, pc.width, pc.height);
    if (!marks) return;
    setPhase('working');
    try {
      await loadModel();
      const k = pc.width / W;
      const box = contextBox(scaleBox(marks, k, W, H), W, H);
      const wg = w.getContext('2d', { willReadFrequently: true })!;
      const area = wg.getImageData(box.x, box.y, box.w, box.h);
      // The paint, scaled up to image pixels for this area.
      const m = new OffscreenCanvas(box.w, box.h);
      const mg = m.getContext('2d', { willReadFrequently: true })!;
      mg.drawImage(pc, box.x * k, box.y * k, box.w * k, box.h * k, 0, 0, box.w, box.h);
      const grow = Math.max(3, Math.round(3 / k));
      const out = await engine.current!.fill(area, mg.getImageData(0, 0, box.w, box.h), grow);
      history.current = [...history.current.slice(-(MAX_UNDO - 1)), { box, before: area }];
      wg.putImageData(new ImageData(out, box.w, box.h), box.x, box.y);
      setUndos(history.current.length); setEdits((n) => n + 1);
      clearPaint(); redraw(); setPhase('idle');
    } catch (e) {
      console.error(e);
      setPhase('error');
    }
  };

  const undo = () => {
    const last = history.current.pop();
    if (!last || !work.current) return;
    work.current.getContext('2d')!.putImageData(last.before, last.box.x, last.box.y);
    setUndos(history.current.length); setEdits((n) => Math.max(0, n - 1));
    redraw();
  };

  const restore = () => {
    if (!work.current || !base) return;
    work.current.getContext('2d')!.drawImage(base, 0, 0);
    history.current = []; setUndos(0); setEdits(0);
    clearPaint(); redraw(); setPhase('idle');
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, select, textarea')) return;
      if (e.key === 'z' && (e.metaKey || e.ctrlKey) && phase !== 'working') { e.preventDefault(); undo(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const exportIt = async () => {
    if (!work.current || !file) return;
    setBusy(true);
    try {
      const blob = await encodeBitmap(await createImageBitmap(work.current), { format, quality: quality / 100, background: format === 'jpeg' ? '#ffffff' : undefined });
      saveBlob(blob, replaceExtension(file.name, `erased.${format === 'jpeg' ? 'jpg' : format}`));
    } catch (e) { console.error(e); }
    finally { setBusy(false); }
  };

  if (!file || !img) return <Dropzone onFiles={pick} ui={ui} multiple={false} />;

  const status = phase === 'working' ? ui.erWorking
    : !model.ready && !model.failed ? (model.total ? fmt(ui.erModelProgress, { loaded: mb(model.loaded), total: mb(model.total) }) : ui.erWaitModel)
    : edits ? fmt(ui.erCount, { n: edits }) : ui.erHint;

  return (
    <div className="work img-first">
      <div className="col">
        <div className="stagebar">
          <button type="button" className="iconbtn" title={ui.undo} aria-label={ui.undo} disabled={!undos || phase === 'working'} onClick={undo}><Undo2 size={18} /></button>
          <button type="button" className="iconbtn" title={ui.erReset} aria-label={ui.erReset} disabled={!edits || phase === 'working'} onClick={restore}><RotateCcw size={18} /></button>
          <button type="button" className={`iconbtn${compare ? ' on' : ''}`} title={ui.erCompare} aria-label={ui.erCompare} disabled={!edits}
            onPointerDown={() => setCompare(true)} onPointerUp={() => setCompare(false)} onPointerLeave={() => setCompare(false)} onPointerCancel={() => setCompare(false)}
            onKeyDown={(e) => e.key === ' ' && setCompare(true)} onKeyUp={() => setCompare(false)}><Eye size={18} /></button>
          <span className="sp" />
          <span className="dim" role="status">{status}</span>
        </div>
        <div className="stagewrap checker er-wrap" aria-busy={phase === 'working'}>
          <div className="stage er-stage" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
            onPointerLeave={() => { if (cursor.current) cursor.current.style.opacity = '0'; }}>
            <canvas ref={view} className="er-canvas" aria-label={file.name} />
            <canvas ref={paint} className="er-paint" aria-hidden="true" />
            <div ref={cursor} className="er-cursor" aria-hidden="true" />
          </div>
          {phase === 'working' && <div className="er-busy"><Loader2 className="spin" size={26} /></div>}
          {(phase === 'error' || model.failed) && (
            <div className="dl" role="alert">
              <AlertCircle size={26} color="var(--bad)" /><strong>{model.failed ? ui.modelFailed : ui.erFailed}</strong>
              <button className="btn" onClick={() => { setPhase('idle'); if (model.failed) void loadModel().catch(() => undefined); else void erase(); }}>
                <RefreshCw size={16} />{ui.retry}
              </button>
            </div>
          )}
        </div>
        <Dropzone onFiles={pick} ui={ui} multiple={false} compact label={ui.changeImage} />
      </div>

      <aside className="panel" aria-label={ui.settings}>
        <h2><SlidersHorizontal size={17} />{ui.settings}</h2>
        <div className="field">
          <label htmlFor="eb">{ui.erBrush}<output>{brush}</output></label>
          <input id="eb" type="range" min={8} max={120} value={brush} onChange={(e) => setBrush(+e.target.value)} />
        </div>
        <p className="hint">{ui.erTip}</p>
        <div className="field">
          <span className="lbl" id="ef">{ui.format}</span>
          <div className="seg" role="radiogroup" aria-labelledby="ef">
            {FORMATS.map(([f, l]) => <button key={f} type="button" role="radio" aria-checked={format === f} onClick={() => setFormat(f)}>{l}</button>)}
          </div>
        </div>
        {format !== 'png' && (
          <div className="field">
            <label htmlFor="eq">{ui.quality}<output>{quality}</output></label>
            <input id="eq" type="range" min={1} max={100} value={quality} onChange={(e) => setQuality(+e.target.value)} />
          </div>
        )}
        {W * H < img.width * img.height && <p className="engine">{ui.scaledDown}</p>}
        <button className="btn primary wide" disabled={busy || !edits || phase === 'working'} onClick={() => void exportIt()}>
          {busy ? <><Loader2 className="spin" size={18} />{ui.exporting}</> : <><Download size={17} />{ui.download}</>}
        </button>
        <p className="engine">MI-GAN · {INPAINT_MODEL_MB} {ui.mb} · {ui.modelOnce}</p>
        <p className="priv"><ShieldCheck size={16} />{ui.privacyNote}</p>
      </aside>
    </div>
  );
}
