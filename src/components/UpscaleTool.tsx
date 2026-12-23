import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Download, Loader2, Maximize2, RefreshCw, ShieldCheck, SlidersHorizontal, Sparkles, X, ZoomIn } from 'lucide-react';
import {
  encodeBitmap, IDENTITY, loadImage, orientToCanvas, replaceExtension, Upscaler, UPSCALE_MODELS, upscaleInputScale, webGpuAvailable,
  type LoadedImage, type OutputFormat, type UpscaleBackend, type UpscaleFactor,
} from '@core';
import Dropzone from './Dropzone';
import { useAnnounce } from '../lib/announce';
import { saveBlob } from '../lib/download';
import { useEngine } from '../lib/useEngine';
import type { Dict } from '../i18n';

type Fmt = Exclude<OutputFormat, 'ico' | 'avif'>;
type Phase = 'idle' | 'loading' | 'working' | 'done' | 'error';
const FORMATS: [Fmt, string][] = [['png', 'PNG'], ['jpeg', 'JPG'], ['webp', 'WebP']];
const formatOf = (f: File): Fmt => (f.type === 'image/jpeg' ? 'jpeg' : f.type === 'image/webp' ? 'webp' : 'png');
const fmt = (s: string, vars: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));
const mb = (n: number) => (n / 1048576).toFixed(0);
const secs = (ms: number) => Math.max(1, Math.round(ms / 1000));

export default function UpscaleTool({ ui }: { ui: Dict['ui'] }) {
  const [file, setFile] = useState<File | null>(null);
  const [img, setImg] = useState<LoadedImage | null>(null);
  const [factor, setFactor] = useState<UpscaleFactor>(2);
  const [gpu, setGpu] = useState<boolean | null>(null);
  const [format, setFormat] = useState<Fmt>('png');
  const [quality, setQuality] = useState(92);
  const [phase, setPhase] = useState<Phase>('idle');
  useAnnounce(phase === 'loading' || phase === 'working', ui.processing, ''); // the status line above the picture reports the result
  const [dl, setDl] = useState({ loaded: 0, total: 0 });
  const [tiles, setTiles] = useState({ done: 0, total: 0, eta: 0 });
  const [result, setResult] = useState<{ canvas: HTMLCanvasElement; ms: number; backend: UpscaleBackend; factor: UpscaleFactor } | null>(null);
  const [split, setSplit] = useState(50);
  const [zoom, setZoom] = useState(false);
  const [busy, setBusy] = useState(false);
  const engine = useRef<Upscaler | null>(null);
  const beforeRef = useRef<HTMLCanvasElement>(null);
  const afterRef = useRef<HTMLCanvasElement>(null);
  useEngine(format);

  useEffect(() => { void webGpuAvailable().then(setGpu); }, []);
  useEffect(() => () => engine.current?.dispose(), []);
  useEffect(() => () => img?.close(), [img]);
  // Without WebGPU ×4 takes minutes: only ×2 is offered.
  useEffect(() => { if (gpu === false) setFactor(2); }, [gpu]);

  const base = useMemo(() => (img ? orientToCanvas(img, IDENTITY) : null), [img]);
  const W = base?.width ?? 0, H = base?.height ?? 0;
  const k = base ? upscaleInputScale(W, H, factor) : 1;
  const inW = Math.max(1, k < 1 ? Math.floor(W * k) : W), inH = Math.max(1, k < 1 ? Math.floor(H * k) : H);
  const shown = result?.factor ?? factor;
  const outW = result ? result.canvas.width : inW * factor, outH = result ? result.canvas.height : inH * factor;

  // Before: the input scaled up the ordinary way, at the output size (so both layers line up).
  useEffect(() => {
    const c = beforeRef.current;
    if (!c || !base) return;
    c.width = outW; c.height = outH;
    const g = c.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(base, 0, 0, outW, outH);
  }, [base, outW, outH]);
  useEffect(() => {
    const c = afterRef.current;
    if (!c || !result) return;
    c.width = result.canvas.width; c.height = result.canvas.height;
    c.getContext('2d')!.drawImage(result.canvas, 0, 0);
  }, [result]);

  const pick = async (files: File[]) => {
    const f = files[0]!;
    cancel();
    setImg(await loadImage(f));
    setFile(f); setFormat(formatOf(f)); setResult(null); setPhase('idle'); setZoom(false); setSplit(50);
  };

  function cancel() {
    if (phase === 'loading' || phase === 'working') { engine.current?.dispose(); engine.current = null; }
    setPhase((p) => (p === 'loading' || p === 'working' ? 'idle' : p));
  }

  const start = async () => {
    if (!base) return;
    const f = factor;
    engine.current ??= new Upscaler();
    const eng = engine.current;
    try {
      setPhase('loading'); setDl({ loaded: 0, total: 0 });
      const backend = await eng.load(f, (loaded, total) => setDl({ loaded, total }));
      setPhase('working'); setTiles({ done: 0, total: 0, eta: 0 });
      const input = document.createElement('canvas');
      input.width = inW; input.height = inH;
      const g = input.getContext('2d', { willReadFrequently: true })!;
      g.imageSmoothingQuality = 'high';
      g.drawImage(base, 0, 0, inW, inH);
      const t0 = performance.now();
      const out = await eng.run(g.getImageData(0, 0, inW, inH), f, (done, total) => {
        const el = performance.now() - t0;
        setTiles({ done, total, eta: done ? (el / done) * (total - done) : 0 });
      });
      const c = document.createElement('canvas');
      c.width = out.width; c.height = out.height;
      c.getContext('2d')!.putImageData(out, 0, 0);
      setResult({ canvas: c, ms: Math.round(performance.now() - t0), backend, factor: f });
      setPhase('done'); setSplit(50);
    } catch (e) {
      if ((e as Error).message === 'cancelled') return;
      console.error(e);
      engine.current?.dispose(); engine.current = null;
      setPhase('error');
    }
  };

  const exportIt = async () => {
    if (!result || !file) return;
    setBusy(true);
    try {
      const blob = await encodeBitmap(await createImageBitmap(result.canvas), { format, quality: quality / 100, background: format === 'jpeg' ? '#ffffff' : undefined });
      saveBlob(blob, replaceExtension(file.name, `x${result.factor}.${format === 'jpeg' ? 'jpg' : format}`));
    } catch (e) { console.error(e); }
    finally { setBusy(false); }
  };

  const drag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!result || (e.type === 'pointermove' && !e.buttons)) return;
    if (e.type === 'pointerdown') e.currentTarget.setPointerCapture(e.pointerId);
    const b = e.currentTarget.getBoundingClientRect();
    setSplit(Math.min(100, Math.max(0, ((e.clientX - b.left) / b.width) * 100)));
  };

  const slide = (e: React.KeyboardEvent) => {
    const to = { ArrowLeft: split - 5, ArrowDown: split - 5, ArrowRight: split + 5, ArrowUp: split + 5, Home: 0, End: 100 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    setSplit(Math.min(100, Math.max(0, to)));
  };

  if (!file || !img) return <Dropzone onFiles={pick} ui={ui} multiple={false} />;

  const working = phase === 'loading' || phase === 'working';
  const pct = phase === 'loading' ? (dl.total ? (dl.loaded / dl.total) * 100 : 0) : tiles.total ? (tiles.done / tiles.total) * 100 : 0;
  const stale = result && result.factor !== factor;

  return (
    <div className="work img-first">
      <div className="col">
        <div className="stagebar">
          <button type="button" className={`iconbtn${zoom ? ' on' : ''}`} title={zoom ? ui.upFit : ui.upActual} aria-label={zoom ? ui.upFit : ui.upActual} aria-pressed={zoom} onClick={() => setZoom((z) => !z)}>
            {zoom ? <Maximize2 size={18} /> : <ZoomIn size={18} />}
          </button>
          <span className="sp" />
          <span className="dim" role="status">
            {result ? fmt(ui.upDone, { w: W, h: H, ow: result.canvas.width, oh: result.canvas.height, s: secs(result.ms) }) : fmt(ui.upSize, { w: W, h: H, ow: outW, oh: outH })}
          </span>
        </div>
        <div className={`stagewrap checker up-wrap${zoom ? ' zoom' : ''}`} aria-busy={working}>
          <div className="up-stage" {...(result ? { tabIndex: 0, role: 'slider', 'aria-label': ui.upCompare, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(split), onKeyDown: slide } : {})} onPointerDown={drag} onPointerMove={drag} style={{ cursor: result ? 'ew-resize' : undefined }}>
            <canvas ref={beforeRef} className="up-canvas" aria-label={file.name} style={zoom ? { width: outW / devicePixelRatio } : undefined} />
            {result && <canvas ref={afterRef} className="up-canvas up-after" aria-hidden="true" style={{ clipPath: `inset(0 0 0 ${split}%)` }} />}
            {result && (
              <>
                <div className="up-line" style={{ left: `${split}%` }} aria-hidden="true"><i /></div>
                <span className="up-tag" style={{ left: 8 }}>{ui.upBefore}</span>
                <span className="up-tag" style={{ right: 8 }}>{fmt(ui.upAfter, { f: shown })}</span>
              </>
            )}
          </div>
          {working && (
            <div className="dl">
              <Loader2 className="spin" size={26} />
              <strong>
                {phase === 'loading'
                  ? (dl.total ? fmt(ui.upModelProgress, { loaded: mb(dl.loaded), total: mb(dl.total) }) : ui.upLoadingModel)
                  : tiles.total ? fmt(ui.upProgress, { done: tiles.done, total: tiles.total }) : ui.upStarting}
              </strong>
              <div className="bar-progress big"><i style={{ width: `${pct}%` }} /></div>
              {phase === 'working' && tiles.done > 0 && tiles.done < tiles.total && <small>{fmt(ui.upEta, { s: secs(tiles.eta) })}</small>}
              <button className="btn" onClick={cancel}><X size={16} />{ui.cancel}</button>
            </div>
          )}
          {phase === 'error' && (
            <div className="dl" role="alert">
              <AlertCircle size={26} color="var(--bad)" /><strong>{ui.upFailed}</strong>
              <button className="btn" onClick={() => void start()}><RefreshCw size={16} />{ui.retry}</button>
            </div>
          )}
        </div>
        {result && <p className="hint">{ui.upCompareHint}</p>}
        <Dropzone onFiles={pick} ui={ui} multiple={false} compact label={ui.changeImage} />
      </div>

      <aside className="panel" aria-label={ui.settings}>
        <h2><SlidersHorizontal size={17} />{ui.settings}</h2>
        <div className="field">
          <span className="lbl" id="uf">{ui.upFactor}</span>
          <div className="seg" role="radiogroup" aria-labelledby="uf">
            {([2, 4] as UpscaleFactor[]).map((f) => (
              <button key={f} type="button" role="radio" aria-checked={factor === f} disabled={working || (f === 4 && gpu === false)} onClick={() => setFactor(f)}>
                ×{f} {f === 2 ? ui.upFaithful : ui.upEnhance}
              </button>
            ))}
          </div>
          <p className="hint">{factor === 2 ? ui.upFaithfulHint : ui.upEnhanceHint}</p>
          {gpu === false && <p className="hint">{ui.upNoGpu}</p>}
          {k < 1 && <p className="hint">{fmt(ui.upShrink, { w: inW, h: inH })}</p>}
        </div>
        <button className="btn primary wide" disabled={working || gpu === null} onClick={() => void start()}>
          {working ? <><Loader2 className="spin" size={18} />{ui.upWorking}</> : <><Sparkles size={17} />{result && !stale ? ui.upAgain : fmt(ui.upStart, { f: factor })}</>}
        </button>

        <div className="field">
          <span className="lbl" id="uo">{ui.format}</span>
          <div className="seg" role="radiogroup" aria-labelledby="uo">
            {FORMATS.map(([f, l]) => <button key={f} type="button" role="radio" aria-checked={format === f} onClick={() => setFormat(f)}>{l}</button>)}
          </div>
        </div>
        {format !== 'png' && (
          <div className="field">
            <label htmlFor="uq">{ui.quality}<output>{quality}</output></label>
            <input id="uq" type="range" min={1} max={100} value={quality} onChange={(e) => setQuality(+e.target.value)} />
          </div>
        )}
        <button className="btn wide" disabled={!result || busy || working} onClick={() => void exportIt()}>
          {busy ? <><Loader2 className="spin" size={18} />{ui.exporting}</> : <><Download size={17} />{result ? fmt(ui.upDownload, { f: result.factor }) : ui.download}</>}
        </button>
        <p className="engine">
          Swin2SR ×{factor} · {UPSCALE_MODELS[factor].mb} {ui.mb} · {result ? (result.backend === 'webgpu' ? 'WebGPU' : 'CPU') : gpu ? 'WebGPU' : gpu === false ? 'CPU' : '…'} · {ui.modelOnce}
        </p>
        <p className="priv"><ShieldCheck size={16} />{ui.privacyNote}</p>
      </aside>
    </div>
  );
}
