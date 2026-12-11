import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Columns3, Download, GripVertical, LayoutGrid, Loader2, Rows3, ShieldCheck, SlidersHorizontal, Trash2, X } from 'lucide-react';
import {
  computeLayout, convertFile, loadImage, moveItem, renderMerge,
  type LoadedImage, type MergeLayout, type MergeMatch, type OutputFormat,
} from '@pic-toolkit/core';
import Dropzone from './Dropzone';
import { saveBlob } from '../lib/download';
import { useEngine } from '../lib/useEngine';
import { useReorder } from '../lib/useReorder';
import type { Dict } from '../i18n';

interface Item { id: number; name: string; thumb: string; img: LoadedImage }
const FORMATS: [OutputFormat, string][] = [['png', 'PNG'], ['jpeg', 'JPG'], ['webp', 'WebP']];
const PREVIEW_MAX = 1100;
let seq = 0;

export default function MergeTool({ ui }: { ui: Dict['ui'] }) {
  const [items, setItems] = useState<Item[]>([]);
  const [layout, setLayout] = useState<MergeLayout>('vertical');
  const [match, setMatch] = useState<MergeMatch>('max');
  const [columns, setColumns] = useState(2);
  const [gap, setGap] = useState(0);
  const [margin, setMargin] = useState(0);
  const [bg, setBg] = useState('');
  const [format, setFormat] = useState<OutputFormat>('png');
  const [quality, setQuality] = useState(90);
  const [busy, setBusy] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  useEngine(format);

  const computed = useMemo(
    () => computeLayout(items.map((i) => ({ w: i.img.width, h: i.img.height })), { layout, match, gap, padding: margin, columns }),
    [items, layout, match, gap, margin, columns],
  );

  // Live preview, rendered small.
  useEffect(() => {
    if (!host.current || !items.length) return;
    const t = setTimeout(() => {
      const k = Math.min(computed.limitScale, PREVIEW_MAX / Math.max(computed.width, computed.height, 1));
      const c = renderMerge(items.map((i) => i.img), computed, k, bg || undefined);
      c.style.cssText = 'display:block;max-width:100%;max-height:min(64vh,620px);width:auto;height:auto;';
      host.current?.replaceChildren(c);
    }, 40);
    return () => clearTimeout(t);
  }, [computed, items, bg]);

  useEffect(() => () => items.forEach((i) => { URL.revokeObjectURL(i.thumb); i.img.close(); }), []); // eslint-disable-line

  const add = async (files: File[]) => {
    const loaded = await Promise.all(files.map(async (f) => {
      try { return { id: ++seq, name: f.name, thumb: URL.createObjectURL(f), img: await loadImage(f) }; } catch { return null; }
    }));
    const ok = loaded.filter((x): x is Item => !!x);
    setItems((prev) => {
      const next = [...prev, ...ok];
      if (!prev.length) setColumns(Math.min(3, Math.max(2, Math.ceil(Math.sqrt(next.length)))));
      return next;
    });
  };
  const remove = (id: number) => setItems((p) => {
    const it = p.find((i) => i.id === id);
    if (it) { URL.revokeObjectURL(it.thumb); it.img.close(); }
    return p.filter((i) => i.id !== id);
  });
  const clear = () => { items.forEach((i) => { URL.revokeObjectURL(i.thumb); i.img.close(); }); setItems([]); };
  const move = (from: number, to: number) => setItems((p) => moveItem(p, from, to));

  const { tileProps, tileClass } = useReorder(move);

  const download = async () => {
    setBusy(true);
    try {
      const c = renderMerge(items.map((i) => i.img), computed, computed.limitScale, bg || undefined);
      const png = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('export'))), 'image/png'));
      const r = format === 'png' && !bg
        ? { blob: png, extension: 'png' }
        : await convertFile(new File([png], 'merged.png', { type: 'image/png' }), { format, quality: quality / 100 });
      saveBlob(r.blob, `merged.${r.extension}`);
    } catch (e) { console.error(e); }
    finally { setBusy(false); }
  };

  if (!items.length) return <Dropzone onFiles={add} ui={ui} />;

  const outW = Math.round(computed.width * computed.limitScale), outH = Math.round(computed.height * computed.limitScale);
  const layouts: [MergeLayout, string, typeof Rows3][] = [['vertical', ui.layoutVertical, Rows3], ['horizontal', ui.layoutHorizontal, Columns3], ['grid', ui.layoutGrid, LayoutGrid]];
  const matches: [MergeMatch, string][] = [['max', ui.matchMax], ['min', ui.matchMin], ['original', ui.matchOriginal]];
  const swatches: [string, string, string?][] = [['', ui.transparent], ['#ffffff', ui.white, '#ffffff'], ['#000000', ui.black, '#000000']];
  const custom = bg && !['#ffffff', '#000000'].includes(bg);

  return (
    <div className="work">
      <div className="col">
        <div className="stagewrap checker"><div className="stage" ref={host} /></div>
        <ul className="tiles" aria-label={ui.dragHint}>
          {items.map((it, i) => (
            <li key={it.id} {...tileProps(i)} className={`thumbtile${tileClass(i)}`} title={it.name}>
              <div className="tt-img checker"><img src={it.thumb} alt={it.name} draggable={false} /></div>
              <span className="tt-n">{i + 1}</span>
              <GripVertical className="tt-grip" size={14} aria-hidden />
              <div className="tt-act">
                <button type="button" className="iconbtn" aria-label={`${ui.moveEarlier}: ${it.name}`} title={ui.moveEarlier} disabled={i === 0} onClick={() => move(i, i - 1)}><ChevronLeft size={15} /></button>
                <button type="button" className="iconbtn" aria-label={`${ui.remove}: ${it.name}`} title={ui.remove} onClick={() => remove(it.id)}><X size={15} /></button>
                <button type="button" className="iconbtn" aria-label={`${ui.moveLater}: ${it.name}`} title={ui.moveLater} disabled={i === items.length - 1} onClick={() => move(i, i + 1)}><ChevronRight size={15} /></button>
              </div>
            </li>
          ))}
          <li className="thumbtile add"><Dropzone onFiles={add} ui={ui} compact /></li>
        </ul>
      </div>

      <aside className="panel" aria-label={ui.settings}>
        <h2><SlidersHorizontal size={17} />{ui.settings}</h2>
        <div className="field">
          <span className="lbl" id="ml">{ui.layout}</span>
          <div className="seg" role="radiogroup" aria-labelledby="ml">
            {layouts.map(([id, label, Icon]) => <button key={id} type="button" role="radio" aria-checked={layout === id} onClick={() => setLayout(id)}><Icon size={15} />{label}</button>)}
          </div>
        </div>
        {layout === 'grid' && (
          <div className="field">
            <label htmlFor="mc">{ui.columns}<output>{columns}</output></label>
            <input id="mc" type="range" min={1} max={Math.max(1, Math.min(8, items.length))} value={Math.min(columns, items.length)} onChange={(e) => setColumns(+e.target.value)} />
          </div>
        )}
        <div className="field">
          <span className="lbl" id="mm2">{ui.matchSize}</span>
          <div className="seg" role="radiogroup" aria-labelledby="mm2">
            {matches.map(([id, label]) => <button key={id} type="button" role="radio" aria-checked={match === id} onClick={() => setMatch(id)}>{label}</button>)}
          </div>
        </div>
        <div className="field">
          <label htmlFor="mg">{ui.gap}<output>{gap} {ui.px}</output></label>
          <input id="mg" type="range" min={0} max={120} value={gap} onChange={(e) => setGap(+e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="mp">{ui.margin}<output>{margin} {ui.px}</output></label>
          <input id="mp" type="range" min={0} max={200} value={margin} onChange={(e) => setMargin(+e.target.value)} />
        </div>
        <div className="field">
          <span className="lbl">{ui.bg}</span>
          <div className="swatches" role="radiogroup" aria-label={ui.bg}>
            {swatches.map(([val, label, color]) => (
              <button key={label} type="button" role="radio" aria-checked={bg === val} aria-label={label} title={label}
                className={`sw${val ? '' : ' checker'}`} style={color ? ({ '--sw': color } as React.CSSProperties) : undefined} onClick={() => setBg(val)} />
            ))}
            <input type="color" className="sw" aria-label={ui.custom} title={ui.custom} role="radio" aria-checked={!!custom} value={custom ? bg : '#3b5bff'} onChange={(e) => setBg(e.target.value)} />
          </div>
        </div>
        <div className="field">
          <span className="lbl" id="mf">{ui.format}</span>
          <div className="seg" role="radiogroup" aria-labelledby="mf">
            {FORMATS.map(([f, label]) => <button key={f} type="button" role="radio" aria-checked={format === f} onClick={() => setFormat(f)}>{label}</button>)}
          </div>
        </div>
        {format !== 'png' && (
          <div className="field">
            <label htmlFor="mq">{ui.quality}<output>{quality}</output></label>
            <input id="mq" type="range" min={1} max={100} value={quality} onChange={(e) => setQuality(+e.target.value)} />
          </div>
        )}
        <p className="engine out">{ui.outputSize}: <b>{outW}×{outH}</b> {ui.px}</p>
        {computed.limitScale < 1 && <p className="engine">{ui.scaledDown}</p>}
        <button className="btn primary wide" disabled={busy} onClick={download}>
          {busy ? <><Loader2 className="spin" size={18} />{ui.exporting}</> : <><Download size={17} />{ui.download}</>}
        </button>
        <button className="btn ghost" onClick={clear}><Trash2 size={16} />{ui.clear}</button>
        <p className="priv"><ShieldCheck size={16} />{ui.privacyNote}</p>
      </aside>
    </div>
  );
}
