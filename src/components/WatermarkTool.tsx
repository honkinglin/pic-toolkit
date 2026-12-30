import { useEffect, useRef, useState } from 'react';
import { Bold, Download, Square, Grid3x3, Image as ImageIcon, Loader2, ShieldCheck, SlidersHorizontal, Sun, Trash2, Type, X } from 'lucide-react';
import {
  ANCHORS, canvasScale, convertFile, DEFAULT_WATERMARK, isAbort, loadImage, makeZip, renderWatermark, replaceExtension,
  type Anchor, type LoadedImage, type OutputFormat, type WatermarkSpec,
} from '@core';
import Dropzone from './Dropzone';
import { useAnnounce } from '../lib/announce';
import { saveBlob } from '../lib/download';
import { merged, numberIn, oneOf, usePersisted } from '../lib/usePersisted';
import type { Dict } from '../i18n';

interface Item { id: number; file: File; thumb: string; img: LoadedImage }
type Fmt = 'original' | 'png' | 'jpeg' | 'webp';
const PREVIEW_MAX = 1100;
let seq = 0;

const originalFormat = (f: File): OutputFormat =>
  f.type === 'image/jpeg' ? 'jpeg' : f.type === 'image/webp' ? 'webp' : f.type === 'image/avif' ? 'avif' : 'png';

export default function WatermarkTool({ ui }: { ui: Dict['ui'] }) {
  const [items, setItems] = useState<Item[]>([]);
  const [sel, setSel] = useState(0);
  // Remembered (your watermark text and style); a logo isn't, so it always opens on text.
  const wmDefaults: WatermarkSpec = { ...DEFAULT_WATERMARK, text: ui.wmDefault };
  const [spec, setSpec] = usePersisted<WatermarkSpec>('watermark.spec', wmDefaults, (v) => { const m = merged(wmDefaults)(v); return m && { ...m, kind: 'text' }; });
  const [logo, setLogo] = useState<{ img: LoadedImage; url: string } | null>(null);
  const [fmt, setFmt] = usePersisted<Fmt>('watermark.format', 'original', oneOf<Fmt>(['original', 'png', 'jpeg', 'webp']));
  const [quality, setQuality] = usePersisted('watermark.quality', 90, numberIn(1, 100));
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  useAnnounce(!!progress, ui.exporting, ''); // ends in a download, which the browser reports
  const host = useRef<HTMLDivElement>(null);
  const logoInput = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);
  const set = <K extends keyof WatermarkSpec>(k: K, v: WatermarkSpec[K]) => setSpec((s) => ({ ...s, [k]: v }));

  const current = items[Math.min(sel, items.length - 1)];

  useEffect(() => {
    if (!host.current || !current) return;
    const t = setTimeout(() => {
      const k = Math.min(1, PREVIEW_MAX / Math.max(current.img.width, current.img.height));
      const c = renderWatermark(current.img, spec, logo?.img ?? null, k);
      c.style.cssText = 'display:block;max-width:100%;max-height:min(64vh,620px);width:auto;height:auto;';
      host.current?.replaceChildren(c);
    }, 30);
    return () => clearTimeout(t);
  }, [current, spec, logo]);

  useEffect(() => () => { items.forEach((i) => { URL.revokeObjectURL(i.thumb); i.img.close(); }); }, []); // eslint-disable-line

  const add = async (files: File[]) => {
    const loaded = await Promise.all(files.map(async (file) => {
      try { return { id: ++seq, file, thumb: URL.createObjectURL(file), img: await loadImage(file) }; } catch { return null; }
    }));
    setItems((p) => [...p, ...loaded.filter((x): x is Item => !!x)]);
  };
  const remove = (id: number) => setItems((p) => {
    const it = p.find((i) => i.id === id);
    if (it) { URL.revokeObjectURL(it.thumb); it.img.close(); }
    return p.filter((i) => i.id !== id);
  });
  const clear = () => { items.forEach((i) => { URL.revokeObjectURL(i.thumb); i.img.close(); }); setItems([]); setSel(0); };

  const pickLogo = async (f: File | undefined) => {
    if (!f) return;
    const img = await loadImage(f);
    setLogo((old) => { if (old) { URL.revokeObjectURL(old.url); old.img.close(); } return { img, url: URL.createObjectURL(f) }; });
  };

  const exportOne = async (it: Item, signal: AbortSignal) => {
    signal.throwIfAborted();
    const c = renderWatermark(it.img, spec, logo?.img ?? null, canvasScale(it.img.width, it.img.height));
    const png = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('export'))), 'image/png'));
    const format = fmt === 'original' ? originalFormat(it.file) : fmt;
    if (format === 'png') return { blob: png, name: replaceExtension(it.file.name, 'watermarked.png') };
    const r = await convertFile(new File([png], it.file.name, { type: 'image/png' }), { format, quality: quality / 100, signal });
    return { blob: r.blob, name: replaceExtension(it.file.name, `watermarked.${r.extension}`) };
  };

  const download = async () => {
    setProgress({ done: 0, total: items.length });
    const ac = new AbortController();
    abort.current = ac;
    try {
      const outs: { blob: Blob; name: string }[] = [];
      for (const it of items) {
        outs.push(await exportOne(it, ac.signal)); // canvases are big: render one at a time
        setProgress((p) => p && { ...p, done: p.done + 1 });
      }
      if (outs.length === 1) saveBlob(outs[0]!.blob, outs[0]!.name);
      else saveBlob(makeZip(await Promise.all(outs.map(async (o) => ({ name: o.name, data: new Uint8Array(await o.blob.arrayBuffer()) })))), 'watermarked.zip');
    } catch (e) { if (!isAbort(e)) console.error(e); }
    finally { setProgress(null); abort.current = null; }
  };

  if (!items.length) return <Dropzone onFiles={add} ui={ui} />;

  const posLabel: Record<Anchor, string> = { tl: ui.posTL, tc: ui.posTC, tr: ui.posTR, ml: ui.posML, mc: ui.posMC, mr: ui.posMR, bl: ui.posBL, bc: ui.posBC, br: ui.posBR };
  const fmts: [Fmt, string][] = [['original', ui.formatOriginal], ['png', 'PNG'], ['jpeg', 'JPG'], ['webp', 'WebP']];
  const lossy = fmt === 'jpeg' || fmt === 'webp' || (fmt === 'original' && items.some((i) => originalFormat(i.file) !== 'png'));
  const busy = !!progress;

  return (
    <div className="work">
      <div className="col">
        <div className="stagewrap checker"><div className="stage" ref={host} /></div>
        {spec.kind === 'image' && !logo && <p className="engine">{ui.pickLogoFirst}</p>}
        <ul className="strip">
          {items.map((it, i) => (
            <li key={it.id} className={i === sel ? 'on' : ''}>
              <button type="button" className="checker" onClick={() => setSel(i)} aria-pressed={i === sel} title={it.file.name}><img src={it.thumb} alt={it.file.name} /></button>
              <button type="button" className="x" aria-label={`${ui.remove}: ${it.file.name}`} title={ui.remove} onClick={() => { remove(it.id); setSel((s) => Math.max(0, s >= i ? s - 1 : s)); }}><X size={12} /></button>
            </li>
          ))}
          <li className="add"><Dropzone onFiles={add} ui={ui} compact /></li>
        </ul>
      </div>

      <aside className="panel" aria-label={ui.settings}>
        <h2><SlidersHorizontal size={17} />{ui.settings}</h2>
        <div className="field">
          <span className="lbl" id="wt">{ui.wmType}</span>
          <div className="seg" role="radiogroup" aria-labelledby="wt">
            <button type="button" role="radio" aria-checked={spec.kind === 'text'} onClick={() => set('kind', 'text')}><Type size={15} />{ui.wmText}</button>
            <button type="button" role="radio" aria-checked={spec.kind === 'image'} onClick={() => set('kind', 'image')}><ImageIcon size={15} />{ui.wmLogo}</button>
          </div>
        </div>
        {spec.kind === 'text' ? (
          <div className="field">
            <label htmlFor="wtx">{ui.wmContent}</label>
            <div className="wmrow">
              <input id="wtx" type="text" className="txt" value={spec.text} onChange={(e) => set('text', e.target.value)} />
              <input type="color" className="sw" aria-label={ui.color} title={ui.color} value={spec.color} onChange={(e) => set('color', e.target.value)} />
              <button type="button" className={`iconbtn${spec.bold ? ' on' : ''}`} aria-pressed={spec.bold} aria-label={ui.bold} title={ui.bold} onClick={() => set('bold', !spec.bold)}><Bold size={16} /></button>
              <button type="button" className={`iconbtn${spec.shadow ? ' on' : ''}`} aria-pressed={spec.shadow} aria-label={ui.shadow} title={ui.shadow} onClick={() => set('shadow', !spec.shadow)}><Sun size={16} /></button>
            </div>
          </div>
        ) : (
          <div className="field">
            <div className="wmrow">
              {logo && <span className="logo-th checker"><img src={logo.url} alt="" /></span>}
              <button type="button" className="btn" style={{ flex: 1 }} onClick={() => logoInput.current?.click()}><ImageIcon size={16} />{ui.chooseLogo}</button>
              <button type="button" className={`iconbtn${spec.shadow ? ' on' : ''}`} aria-pressed={spec.shadow} aria-label={ui.shadow} title={ui.shadow} onClick={() => set('shadow', !spec.shadow)}><Sun size={16} /></button>
              <input ref={logoInput} type="file" accept="image/*,.svg" hidden onChange={(e) => { void pickLogo(e.target.files?.[0]); e.target.value = ''; }} />
            </div>
          </div>
        )}
        <div className="field">
          <span className="lbl" id="wp">{ui.position}</span>
          <div className="posrow">
            <div className="pos9" role="radiogroup" aria-labelledby="wp">
              {ANCHORS.map((a) => <button key={a} type="button" role="radio" aria-checked={spec.position === a} aria-label={posLabel[a]} title={posLabel[a]} onClick={() => set('position', a)}><i /></button>)}
            </div>
            <button type="button" className={`tilebtn${spec.position === 'tile' ? ' on' : ''}`} role="radio" aria-checked={spec.position === 'tile'} onClick={() => set('position', 'tile')}><Grid3x3 size={18} />{ui.tile}</button>
          </div>
        </div>
        <div className="field">
          <label htmlFor="ws">{ui.size}<output>{spec.size}%</output></label>
          <input id="ws" type="range" min={1} max={30} step={0.5} value={spec.size} onChange={(e) => set('size', +e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="wo">{ui.opacity}<output>{Math.round(spec.opacity * 100)}%</output></label>
          <input id="wo" type="range" min={5} max={100} value={Math.round(spec.opacity * 100)} onChange={(e) => set('opacity', +e.target.value / 100)} />
        </div>
        <div className="field">
          <label htmlFor="wr">{ui.rotation}<output>{spec.rotation}°</output></label>
          <input id="wr" type="range" min={-90} max={90} value={spec.rotation} onChange={(e) => set('rotation', +e.target.value)} />
        </div>
        {spec.position === 'tile' ? (
          <div className="field">
            <label htmlFor="wsp">{ui.spacing}<output>{spec.spacing.toFixed(1)}×</output></label>
            <input id="wsp" type="range" min={0.2} max={4} step={0.1} value={spec.spacing} onChange={(e) => set('spacing', +e.target.value)} />
          </div>
        ) : (
          <div className="field">
            <label htmlFor="wm">{ui.margin}<output>{spec.margin}%</output></label>
            <input id="wm" type="range" min={0} max={20} step={0.5} value={spec.margin} onChange={(e) => set('margin', +e.target.value)} />
          </div>
        )}
        <div className="field">
          <span className="lbl" id="wf">{ui.format}</span>
          <div className="seg" role="radiogroup" aria-labelledby="wf">
            {fmts.map(([f, label]) => <button key={f} type="button" role="radio" aria-checked={fmt === f} onClick={() => setFmt(f)}>{label}</button>)}
          </div>
        </div>
        {lossy && (
          <div className="field">
            <label htmlFor="wq">{ui.quality}<output>{quality}</output></label>
            <input id="wq" type="range" min={1} max={100} value={quality} onChange={(e) => setQuality(+e.target.value)} />
          </div>
        )}
        {items.some((i) => canvasScale(i.img.width, i.img.height) < 1) && <p className="engine">{ui.scaledDown}</p>}
        {busy ? (
          <div className="runrow">
            <button className="btn primary wide" disabled><Loader2 className="spin" size={18} />{ui.exporting} {progress!.done}/{progress!.total}</button>
            <button className="btn" onClick={() => abort.current?.abort()}><Square size={14} fill="currentColor" />{ui.cancel}</button>
          </div>
        ) : (
          <button className="btn primary wide" disabled={spec.kind === 'image' && !logo} onClick={download}>
            <Download size={17} />{items.length > 1 ? ui.downloadAll : ui.download}
          </button>
        )}
        {busy && <div className="bar-progress" role="progressbar" aria-label={ui.processing} aria-valuemin={0} aria-valuemax={progress!.total} aria-valuenow={progress!.done}><i style={{ width: `${(progress!.done / progress!.total) * 100}%` }} /></div>}
        <button className="btn ghost" onClick={clear}><Trash2 size={16} />{ui.clear}</button>
        <p className="priv"><ShieldCheck size={16} />{ui.privacyNote}</p>
      </aside>
    </div>
  );
}
