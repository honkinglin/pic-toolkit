import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Loader2, ScanFace, ShieldCheck, SlidersHorizontal, SquarePlus, Trash2, Undo2, X } from 'lucide-react';
import {
  applyRedactions, detectFaces, dragRect, overlap, encodeBitmap, IDENTITY, loadImage, nudgeRect, normalizeRect, orientToCanvas, replaceExtension,
  type Handle, type LoadedImage, type StillFormat, type Rect, type RedactStyle,
} from '@core';
import Dropzone from './Dropzone';
import { saveBlob } from '../lib/download';
import { useEngine } from '../lib/useEngine';
import type { Dict } from '../i18n';

type Fmt = Exclude<StillFormat, 'avif'>;
const FORMATS: [Fmt, string][] = [['png', 'PNG'], ['jpeg', 'JPG'], ['webp', 'WebP']];
const STYLES: RedactStyle[] = ['mosaic', 'blur', 'solid'];
const COLORS = ['#000000', '#ffffff', '#9ca3af'];
const HANDLES: Exclude<Handle, 'move'>[] = ['nw', 'ne', 'se', 'sw'];
const PREVIEW_MAX = 1600;
const MEDIAPIPE_WASM = import.meta.env.PUBLIC_MEDIAPIPE_WASM as string;
const FACE_MODEL = '/models/face_landmarker-v1.task';

const formatOf = (f: File): Fmt => (f.type === 'image/jpeg' ? 'jpeg' : f.type === 'image/webp' ? 'webp' : 'png');

export default function RedactTool({ ui }: { ui: Dict['ui'] }) {
  const [file, setFile] = useState<File | null>(null);
  const [img, setImg] = useState<LoadedImage | null>(null);
  const [regions, setRegions] = useState<Rect[]>([]);
  const [history, setHistory] = useState<Rect[][]>([]);
  const [sel, setSel] = useState<number | null>(null);
  const [style, setStyle] = useState<RedactStyle>('mosaic');
  const [strength, setStrength] = useState(5);
  const [color, setColor] = useState('#000000');
  const [format, setFormat] = useState<Fmt>('png');
  const [quality, setQuality] = useState(90);
  const [busy, setBusy] = useState(false);
  /** Face search: running (with progress), or its outcome for the last image. */
  const [faces, setFaces] = useState<{ state: 'idle' | 'running' | 'done' | 'failed'; found: number; done: number; total: number }>({ state: 'idle', found: 0, done: 0, total: 0 });
  const preview = useRef<HTMLCanvasElement>(null);
  const boxes = useRef<HTMLDivElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const drag = useRef<{ mode: 'new' | Handle; i: number; start: Rect; x: number; y: number; scale: number; ox: number; oy: number; before: Rect[] } | null>(null);
  useEngine(format);

  const base = useMemo(() => (img ? orientToCanvas(img, IDENTITY) : null), [img]);
  const W = base?.width ?? 0, H = base?.height ?? 0;
  const scale = base ? Math.min(1, PREVIEW_MAX / Math.max(W, H)) : 1;
  const opts = { style, strength, color };

  useEffect(() => () => img?.close(), [img]);

  // Redraw the preview: the image at preview size with the redactions applied.
  useEffect(() => {
    const c = preview.current;
    if (!c || !base) return;
    c.width = Math.round(W * scale); c.height = Math.round(H * scale);
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(base, 0, 0, c.width, c.height);
    applyRedactions(c, regions, opts, scale);
  }, [base, regions, style, strength, color]); // eslint-disable-line

  const pick = async (files: File[]) => {
    const f = files[0]!;
    setImg(await loadImage(f));
    setFile(f); setRegions([]); setHistory([]); setSel(null); setFormat(formatOf(f));
    setFaces({ state: 'idle', found: 0, done: 0, total: 0 });
  };

  const commit = useCallback((next: Rect[], before: Rect[]) => { setHistory((h) => [...h.slice(-49), before]); setRegions(next); }, []);
  const undo = () => setHistory((h) => { if (!h.length) return h; setRegions(h[h.length - 1]!); setSel(null); return h.slice(0, -1); });
  const del = (i: number) => { commit(regions.filter((_, k) => k !== i), regions); setSel(null); };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, select, textarea')) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && sel !== null) { e.preventDefault(); del(sel); }
      if (e.key === 'z' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); undo(); }
      if (e.key === 'Escape') setSel(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const toImage = (e: React.PointerEvent, el: HTMLElement) => {
    const b = el.getBoundingClientRect();
    const k = W / b.width;
    return { x: (e.clientX - b.left) * k, y: (e.clientY - b.top) * k, k };
  };

  const onStageDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = toImage(e, e.currentTarget);
    const r = { x: p.x, y: p.y, w: 0, h: 0 };
    drag.current = { mode: 'new', i: regions.length, start: r, x: e.clientX, y: e.clientY, scale: p.k, ox: p.x, oy: p.y, before: regions };
    setRegions([...regions, r]);
    setSel(regions.length);
  };
  const onBoxDown = (i: number, mode: Handle) => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    const stage = (e.currentTarget as HTMLElement).closest<HTMLElement>('.rd-stage')!;
    stage.setPointerCapture(e.pointerId);
    const p = toImage(e, stage);
    drag.current = { mode, i, start: regions[i]!, x: e.clientX, y: e.clientY, scale: p.k, ox: p.x, oy: p.y, before: regions };
    setSel(i);
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = (e.clientX - d.x) * d.scale, dy = (e.clientY - d.y) * d.scale;
    const next = d.mode === 'new'
      ? { x: Math.min(d.ox, d.ox + dx), y: Math.min(d.oy, d.oy + dy), w: Math.abs(dx), h: Math.abs(dy) }
      : dragRect(d.start, d.mode, dx, dy, W, H, null, 4);
    setRegions((rs) => rs.map((r, k) => (k === d.i ? normalizeRect(next, W, H, 0) : r)));
  };
  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    const r = regions[d.i];
    const tiny = !r || r.w * scale < 4 || r.h * scale < 4;
    if (d.mode === 'new' && tiny) { setRegions(d.before); setSel(null); return; } // a click, not a box
    if (r && (r.x !== d.start.x || r.y !== d.start.y || r.w !== d.start.w || r.h !== d.start.h || d.mode === 'new')) commit(regions, d.before);
  };

  /** A box in the middle, for keyboards: move and size it with the arrow keys. */
  const addBox = () => {
    const w = Math.round(W / 4), h = Math.round(H / 4), i = regions.length;
    commit([...regions, { x: Math.round((W - w) / 2), y: Math.round((H - h) / 2), w, h }], regions);
    setSel(i);
    requestAnimationFrame(() => boxes.current?.querySelectorAll<HTMLElement>('.rd-box')[i]?.focus());
  };
  const onBoxKey = (i: number) => (e: React.KeyboardEvent) => {
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault(); e.stopPropagation(); // the window's handler would delete the selected box as well
      del(i);
      addButton.current?.focus();
      return;
    }
    const next = nudgeRect(regions[i]!, e.key, e.shiftKey, W, H, null, 4);
    if (!next) return;
    e.preventDefault();
    commit(regions.map((r, k) => (k === i ? next : r)), regions);
  };

  /** Add a box over every face not already covered by one. */
  const findFaces = async () => {
    if (!base || faces.state === 'running') return;
    setFaces({ state: 'running', found: 0, done: 0, total: 0 });
    try {
      const found = await detectFaces(base, MEDIAPIPE_WASM, FACE_MODEL, (done, total) => setFaces((f) => ({ ...f, done, total })));
      // Faces already under a box (drawn by hand or found before) keep that box.
      const added = found.filter((b) => !regions.some((r) => overlap(r, b) > 0.5));
      if (added.length) { commit([...regions, ...added], regions); setSel(null); }
      setFaces({ state: 'done', found: found.length, done: 0, total: 0 });
    } catch (e) {
      console.error(e);
      setFaces({ state: 'failed', found: 0, done: 0, total: 0 });
    }
  };

  const exportIt = async () => {
    if (!base || !file) return;
    setBusy(true);
    try {
      const c = document.createElement('canvas');
      c.width = W; c.height = H;
      c.getContext('2d', { willReadFrequently: true })!.drawImage(base, 0, 0);
      applyRedactions(c, regions, opts, 1);
      const blob = await encodeBitmap(await createImageBitmap(c), { format, quality: quality / 100, background: format === 'jpeg' ? '#ffffff' : undefined });
      saveBlob(blob, replaceExtension(file.name, `redacted.${format === 'jpeg' ? 'jpg' : format}`));
    } catch (e) { console.error(e); }
    finally { setBusy(false); }
  };

  if (!file || !img) return <Dropzone onFiles={pick} ui={ui} multiple={false} />;
  const pct = (v: number, t: number) => `${(v / t) * 100}%`;

  return (
    <div className="work img-first">
      <div className="col">
        <div className="stagebar">
          <button type="button" className="iconbtn" title={ui.undo} aria-label={ui.undo} disabled={!history.length} onClick={undo}><Undo2 size={18} /></button>
          <button type="button" className="iconbtn" title={ui.rdClearAll} aria-label={ui.rdClearAll} disabled={!regions.length} onClick={() => { commit([], regions); setSel(null); }}><Trash2 size={18} /></button>
          <button ref={addButton} type="button" className="iconbtn" title={ui.rdAdd} aria-label={ui.rdAdd} onClick={addBox}><SquarePlus size={18} /></button>
          <span className="sp" />
          <span className="dim" role="status">{regions.length ? ui.rdCount.replace('{n}', String(regions.length)) : ui.rdHint}</span>
        </div>
        <div className="stagewrap checker">
          <div ref={boxes} className="stage rd-stage" onPointerDown={onStageDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
            <canvas ref={preview} className="rd-canvas" aria-label={file.name} />
            {regions.map((r, i) => (
              <div key={i} className={`rd-box${sel === i ? ' on' : ''}`} tabIndex={0} role="application" aria-label={ui.rdBoxKeys.replace('{i}', String(i + 1))} onFocus={() => setSel(i)} onKeyDown={onBoxKey(i)} style={{ left: pct(r.x, W), top: pct(r.y, H), width: pct(r.w, W), height: pct(r.h, H) }}
                onPointerDown={onBoxDown(i, 'move')}>
                {sel === i && <>
                  {HANDLES.map((h) => <b key={h} className={`hd hd-${h}`} onPointerDown={onBoxDown(i, h)} />)}
                  <button type="button" className="rd-del" title={ui.remove} aria-label={ui.remove} onPointerDown={(e) => e.stopPropagation()} onClick={() => del(i)}><X size={14} /></button>
                </>}
              </div>
            ))}
          </div>
        </div>
        <Dropzone onFiles={pick} ui={ui} multiple={false} compact label={ui.changeImage} />
      </div>

      <aside className="panel" aria-label={ui.settings}>
        <h2><SlidersHorizontal size={17} />{ui.settings}</h2>
        <button className="btn wide" disabled={faces.state === 'running'} onClick={() => void findFaces()}>
          {faces.state === 'running' ? <Loader2 className="spin" size={17} /> : <ScanFace size={17} />}
          {faces.state === 'running' && faces.total ? ui.rdFacesProgress.replace('{done}', String(faces.done)).replace('{total}', String(faces.total)) : ui.rdFaces}
        </button>
        {faces.state === 'done' && <p className="hint" role="status">{faces.found ? ui.rdFacesFound.replace('{n}', String(faces.found)) : ui.rdFacesNone}</p>}
        {faces.state === 'failed' && <p className="hint bad" role="status">{ui.rdFacesFailed}</p>}
        <div className="field">
          <span className="lbl" id="rs">{ui.rdStyle}</span>
          <div className="seg" role="radiogroup" aria-labelledby="rs">
            {STYLES.map((s) => <button key={s} type="button" role="radio" aria-checked={style === s} onClick={() => setStyle(s)}>{ui[`rd_${s}`]}</button>)}
          </div>
        </div>
        {style === 'solid' ? (
          <div className="field">
            <span className="lbl">{ui.color}</span>
            <div className="swatches" role="radiogroup" aria-label={ui.color}>
              {COLORS.map((c) => <button key={c} type="button" role="radio" aria-checked={color === c} aria-label={c} title={c} className="sw" style={{ '--sw': c } as React.CSSProperties} onClick={() => setColor(c)} />)}
              <input type="color" className="sw" aria-label={ui.custom} title={ui.custom} data-on={!COLORS.includes(color)} value={COLORS.includes(color) ? '#2563eb' : color} onChange={(e) => setColor(e.target.value)} />
            </div>
          </div>
        ) : (
          <div className="field">
            <label htmlFor="rst">{ui.rdStrength}<output>{strength}</output></label>
            <input id="rst" type="range" min={1} max={10} value={strength} onChange={(e) => setStrength(+e.target.value)} />
          </div>
        )}
        <p className="hint">{ui.rdSafeHint}</p>
        <div className="field">
          <span className="lbl" id="rf">{ui.format}</span>
          <div className="seg" role="radiogroup" aria-labelledby="rf">
            {FORMATS.map(([f, l]) => <button key={f} type="button" role="radio" aria-checked={format === f} onClick={() => setFormat(f)}>{l}</button>)}
          </div>
        </div>
        {format !== 'png' && (
          <div className="field">
            <label htmlFor="rq">{ui.quality}<output>{quality}</output></label>
            <input id="rq" type="range" min={1} max={100} value={quality} onChange={(e) => setQuality(+e.target.value)} />
          </div>
        )}
        {W * H < img.width * img.height && <p className="engine">{ui.scaledDown}</p>}
        <button className="btn primary wide" disabled={busy || !regions.length} onClick={() => void exportIt()}>
          {busy ? <><Loader2 className="spin" size={18} />{ui.exporting}</> : <><Download size={17} />{ui.download}</>}
        </button>
        <p className="priv"><ShieldCheck size={16} />{ui.rdPrivacy}</p>
      </aside>
    </div>
  );
}
