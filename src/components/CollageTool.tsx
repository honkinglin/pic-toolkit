import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, GripVertical, Loader2, Locate, RotateCcw, ShieldCheck, SlidersHorizontal, Trash2, X } from 'lucide-react';
import {
  canvasScale, CENTERED, COLLAGE_MAX, COLLAGE_ZOOM_MAX, collageLayout, collageTemplates, convertFile, loadImage, moveDivider, moveItem, panView, renderCollage,
  type Divider, type LoadedImage, type OutputFormat, type PhotoView, type Split,
} from '@core';
import Dropzone from './Dropzone';
import { saveBlob } from '../lib/download';
import { useAnnounce } from '../lib/announce';
import { useEngine } from '../lib/useEngine';
import { merged, oneOf, usePersisted } from '../lib/usePersisted';
import { useReorder } from '../lib/useReorder';
import type { Dict } from '../i18n';

/** `small`: a copy to draw the preview from, so dragging stays smooth with camera photos. */
interface Item { id: number; name: string; thumb: string; img: LoadedImage; small: HTMLCanvasElement; view: PhotoView }
const FORMATS: [OutputFormat, string][] = [['jpeg', 'JPG'], ['png', 'PNG'], ['webp', 'WebP']];
const RATIOS = ['1:1', '4:5', '3:4', '9:16', '4:3', '3:2', '16:9'] as const;
const WIDTHS = [1080, 2160, 3240] as const;
/** Gap, margin and corners are thousandths of the width: the collage looks the same at every size. */
const UNITS = 1000;
const LOOK = { ratio: '1:1', width: 2160, gap: 12, margin: 12, radius: 0, bg: '#ffffff', quality: 90 };
const PREVIEW = 1100, SMALL = 1200;
const fmt = (s: string, vars: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));
const pct = (n: number, of: number) => `${(n / of) * 100}%`;
let seq = 0;

function shrink(img: LoadedImage): HTMLCanvasElement {
  const k = Math.min(1, SMALL / Math.max(img.width, img.height)), c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
  const g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(img.source, 0, 0, c.width, c.height);
  return c;
}

export default function CollageTool({ ui }: { ui: Dict['ui'] }) {
  const [items, setItems] = useState<Item[]>([]);
  const [look, setLook] = usePersisted('collage.look', LOOK, merged(LOOK));
  const [format, setFormat] = usePersisted<OutputFormat>('collage.format', 'jpeg', oneOf<OutputFormat>(['jpeg', 'png', 'webp']));
  /** The template chosen for `n` photos, and its changed version once a line was moved. Another number starts afresh. */
  const [choice, setChoice] = useState<{ n: number; pick: number; own?: Split }>({ n: 0, pick: 0 });
  const [sel, setSel] = useState<number | null>(null);
  const [tooMany, setTooMany] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  useEngine(format);
  useAnnounce(busy, ui.exporting, failed ? '' : ui.srDone);
  const set = (x: Partial<typeof LOOK>) => setLook((p) => ({ ...p, ...x }));

  const n = items.length;
  const templates = useMemo(() => collageTemplates(n), [n]);
  const { pick, own } = choice.n === n ? choice : { pick: 0, own: undefined };
  const tree = own ?? templates[pick] ?? null;
  const ratio = (RATIOS as readonly string[]).includes(look.ratio) ? look.ratio : LOOK.ratio;
  const [rw, rh] = ratio.split(':').map(Number) as [number, number];
  const frame = { width: UNITS, height: (UNITS * rh) / rw, gap: look.gap, margin: look.margin, radius: look.radius };
  const { cells, dividers } = useMemo(() => collageLayout(tree, frame), [tree, ratio, look.gap, look.margin]); // eslint-disable-line
  const outW = (WIDTHS as readonly number[]).includes(look.width) ? look.width : LOOK.width;
  const fit = canvasScale(outW, (outW * rh) / rw), scale = (outW * fit) / UNITS;

  useEffect(() => {
    const c = canvas.current;
    if (!c || !n) return;
    const f = requestAnimationFrame(() => {
      renderCollage(items.map((i) => ({ source: i.small, width: i.small.width, height: i.small.height, view: i.view })), cells, frame, PREVIEW / Math.max(frame.width, frame.height), look.bg || undefined, c);
    });
    return () => cancelAnimationFrame(f);
  }, [items, cells, look.radius, look.bg]); // eslint-disable-line

  const live = useRef(items);
  live.current = items;
  useEffect(() => () => live.current.forEach((i) => { URL.revokeObjectURL(i.thumb); i.img.close(); }), []);

  const add = async (files: File[]) => {
    const room = COLLAGE_MAX - live.current.length;
    setTooMany(files.length > room);
    const loaded = await Promise.all(files.slice(0, room).map(async (f): Promise<Item | null> => {
      try {
        const img = await loadImage(f);
        return { id: ++seq, name: f.name, thumb: URL.createObjectURL(f), img, small: shrink(img), view: CENTERED };
      } catch { return null; }
    }));
    const ok = loaded.filter((x): x is Item => !!x);
    setFailed(ok.length < loaded.length);
    setItems((p) => [...p, ...ok].slice(0, COLLAGE_MAX));
  };
  const drop = (gone: (i: Item) => boolean) => {
    items.filter(gone).forEach((i) => { URL.revokeObjectURL(i.thumb); i.img.close(); });
    setItems((p) => p.filter((i) => !gone(i)));
    setTooMany(false);
    setFailed(false);
  };
  const move = (from: number, to: number) => setItems((p) => moveItem(p, from, to));
  const { tileProps, tileClass } = useReorder(move);

  const setView = (id: number, f: (v: PhotoView, i: Item) => PhotoView) => setItems((p) => p.map((i) => (i.id === id ? { ...i, view: f(i.view, i) } : i)));
  const pan = (k: number, dx: number, dy: number) => setView(items[k]!.id, (v, i) => panView(i.img.width, i.img.height, cells[k]!, v, dx, dy));
  /** Layout units per screen pixel. */
  const perPx = () => UNITS / (box.current?.clientWidth || UNITS);

  // Photos: a mouse drags them at once; a finger scrolls the page until the photo is chosen with a tap.
  const drag = useRef<{ x: number; y: number; moved: boolean; was: boolean } | null>(null);
  const cellProps = (k: number, id: number) => ({
    onPointerDown: (e: React.PointerEvent) => {
      drag.current = null;
      if (e.button !== 0 || (e.pointerType !== 'mouse' && sel !== id)) return;
      drag.current = { x: e.clientX, y: e.clientY, moved: false, was: sel === id };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: React.PointerEvent) => {
      const d = drag.current;
      if (!d || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
      const dx = e.clientX - d.x, dy = e.clientY - d.y;
      if (!d.moved && Math.hypot(dx, dy) < 4) return;
      d.moved = true; d.x = e.clientX; d.y = e.clientY;
      if (sel !== id) setSel(id);
      pan(k, dx * perPx(), dy * perPx());
    },
    onClick: () => {
      const d = drag.current;
      drag.current = null;
      if (!d?.moved) setSel(sel === id ? null : id);
    },
    onKeyDown: (e: React.KeyboardEvent) => {
      const step = ({ ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] } as Record<string, [number, number]>)[e.key];
      if (!step) return;
      e.preventDefault();
      setSel(id);
      pan(k, step[0] * 20, step[1] * 20);
    },
  });

  const shift = (d: Divider, at: number) => setChoice({ n, pick, own: moveDivider(tree, d.path, d.index, at) });
  const dividerProps = (d: Divider) => {
    // Its two parts, end to end: from the start of the first to the end of the second.
    const across = d.dir === 'row';
    return {
      onPointerDown: (e: React.PointerEvent) => { if (e.button === 0) { e.preventDefault(); (e.currentTarget as HTMLElement).focus(); e.currentTarget.setPointerCapture(e.pointerId); } },
      onPointerMove: (e: React.PointerEvent) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
        const b = box.current!.getBoundingClientRect(), pos = across ? (e.clientX - b.left) * perPx() : (e.clientY - b.top) * perPx();
        const [from, len] = d.span;
        shift(d, (pos - from) / len);
      },
      onKeyDown: (e: React.KeyboardEvent) => {
        const by = e.key === (across ? 'ArrowLeft' : 'ArrowUp') ? -0.02 : e.key === (across ? 'ArrowRight' : 'ArrowDown') ? 0.02 : 0;
        if (!by) return;
        e.preventDefault();
        shift(d, d.at + by);
      },
    };
  };

  const download = async () => {
    setBusy(true);
    setFailed(false);
    try {
      const c = renderCollage(items.map((i) => ({ source: i.img.source, width: i.img.width, height: i.img.height, view: i.view })), cells, frame, scale, look.bg || undefined);
      const png = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('export'))), 'image/png'));
      c.width = c.height = 0;
      const r = await convertFile(new File([png], 'collage.png', { type: 'image/png' }), { format, quality: look.quality / 100 });
      saveBlob(r.blob, `collage.${r.extension}`);
    } catch (e) { console.error(e); setFailed(true); }
    finally { setBusy(false); }
  };

  if (!n) return <><Dropzone onFiles={(f) => void add(f)} ui={ui} />{failed && <p className="engine bad" role="alert">{ui.failed}</p>}</>;

  const at = items.findIndex((i) => i.id === sel), cur = items[at];
  const swatches: [string, string, string?][] = [['#ffffff', ui.white, '#ffffff'], ['#000000', ui.black, '#000000'], ['', ui.transparent]];
  const custom = look.bg && !['#ffffff', '#000000'].includes(look.bg);
  const range = (id: string, label: string, key: 'gap' | 'margin' | 'radius', max: number) => (
    <div className="field">
      <label htmlFor={id}>{label}<output>{look[key]}</output></label>
      <input id={id} type="range" min={0} max={max} value={look[key]} onChange={(e) => set({ [key]: +e.target.value })} />
    </div>
  );

  return (
    <div className="work img-first">
      <div className="col">
        <div className="stagewrap checker cg-stage">
          <div className="cg-box" ref={box} style={{ '--r': rw / rh } as React.CSSProperties}>
            <canvas ref={canvas} aria-hidden />
            {cells.map((c, k) => {
              const it = items[k]!;
              return (
                <button key={it.id} type="button" className={`cg-cell${it.id === sel ? ' on' : ''}`} aria-pressed={it.id === sel} aria-label={`${fmt(ui.cgPhoto, { n: k + 1 })}: ${it.name}`} {...cellProps(k, it.id)}
                  style={{ left: pct(c.x, frame.width), top: pct(c.y, frame.height), width: pct(c.w, frame.width), height: pct(c.h, frame.height), borderRadius: `${pct(Math.min(look.radius, c.w / 2, c.h / 2), c.w)} / ${pct(Math.min(look.radius, c.w / 2, c.h / 2), c.h)}` }} />
              );
            })}
            {dividers.map((d, k) => (
              <div key={`${d.path.join('.')}:${d.index}`} className={`cg-div ${d.dir}`} role="separator" tabIndex={0} aria-label={fmt(ui.cgLine, { n: k + 1 })} aria-orientation={d.dir === 'row' ? 'vertical' : 'horizontal'}
                aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(d.at * 100)} {...dividerProps(d)}
                style={d.dir === 'row' ? { left: pct(d.rect.x + d.rect.w / 2, frame.width), top: pct(d.rect.y, frame.height), height: pct(d.rect.h, frame.height) } : { top: pct(d.rect.y + d.rect.h / 2, frame.height), left: pct(d.rect.x, frame.width), width: pct(d.rect.w, frame.width) }} />
            ))}
          </div>
        </div>
        <div className="cg-tools">
          {cur ? (
            <>
              <label htmlFor="cgz">{fmt(ui.cgPhoto, { n: at + 1 })} · {ui.cgZoom}</label>
              <input id="cgz" type="range" min={1} max={COLLAGE_ZOOM_MAX} step={0.05} value={cur.view.zoom} onChange={(e) => setView(cur.id, (v) => ({ ...v, zoom: +e.target.value }))} />
              <button type="button" className="iconbtn" aria-label={ui.cgCenter} title={ui.cgCenter} onClick={() => setView(cur.id, () => CENTERED)}><Locate size={17} /></button>
            </>
          ) : <p className="hint">{n > 1 ? ui.cgHint : ui.cgHintOne}</p>}
        </div>
        <ul className="tiles" aria-label={ui.dragHint}>
          {items.map((it, i) => (
            <li key={it.id} {...tileProps(i)} className={`thumbtile${tileClass(i)}`} title={it.name}>
              <div className="tt-img checker"><img src={it.thumb} alt={it.name} draggable={false} /></div>
              <span className="tt-n">{i + 1}</span>
              <GripVertical className="tt-grip" size={14} aria-hidden />
              <div className="tt-act">
                <button type="button" className="iconbtn" aria-label={`${ui.moveEarlier}: ${it.name}`} title={ui.moveEarlier} disabled={i === 0} onClick={() => move(i, i - 1)}><ChevronLeft size={15} /></button>
                <button type="button" className="iconbtn" aria-label={`${ui.remove}: ${it.name}`} title={ui.remove} onClick={() => drop((x) => x.id === it.id)}><X size={15} /></button>
                <button type="button" className="iconbtn" aria-label={`${ui.moveLater}: ${it.name}`} title={ui.moveLater} disabled={i === n - 1} onClick={() => move(i, i + 1)}><ChevronRight size={15} /></button>
              </div>
            </li>
          ))}
          {n < COLLAGE_MAX && <li className="thumbtile add"><Dropzone onFiles={(f) => void add(f)} ui={ui} compact /></li>}
        </ul>
        {tooMany && <p className="engine" role="status">{fmt(ui.cgTooMany, { n: COLLAGE_MAX })}</p>}
        {failed && <p className="engine bad" role="alert">{ui.failed}</p>}
      </div>

      <aside className="panel" aria-label={ui.settings}>
        <h2><SlidersHorizontal size={17} />{ui.settings}</h2>
        {templates.length > 1 && (
          <div className="field">
            <span className="lbl" id="cgt">{ui.cgTemplate}</span>
            <div className="cg-templates" role="radiogroup" aria-labelledby="cgt">
              {templates.map((t, k) => (
                <button key={k} type="button" role="radio" aria-checked={pick === k} aria-label={fmt(ui.cgTemplateN, { n: k + 1 })} onClick={() => setChoice({ n, pick: k })}>
                  <svg viewBox="0 0 40 40" aria-hidden>{collageLayout(t, { width: 40, height: 40, gap: 2.5, margin: 0 }).cells.map((c, i) => <rect key={i} x={c.x} y={c.y} width={c.w} height={c.h} rx={1.5} />)}</svg>
                </button>
              ))}
            </div>
            {own && <button type="button" className="btn" onClick={() => setChoice({ n, pick })}><RotateCcw size={15} />{ui.cgReset}</button>}
          </div>
        )}
        <div className="field">
          <span className="lbl" id="cgr">{ui.ratio}</span>
          <div className="szchips" role="radiogroup" aria-labelledby="cgr">
            {RATIOS.map((r) => <button key={r} type="button" role="radio" aria-checked={ratio === r} className={`szchip${ratio === r ? ' on' : ''}`} onClick={() => set({ ratio: r })}>{r}</button>)}
          </div>
        </div>
        {n > 1 && range('cgg', ui.gap, 'gap', 60)}
        {range('cgm', ui.margin, 'margin', 100)}
        {range('cgc', ui.cgCorners, 'radius', 120)}
        <div className="field">
          <span className="lbl">{ui.bg}</span>
          <div className="swatches" role="radiogroup" aria-label={ui.bg}>
            {swatches.map(([val, label, color]) => (
              <button key={label} type="button" role="radio" aria-checked={look.bg === val} aria-label={label} title={label}
                className={`sw${val ? '' : ' sw-none'}`} style={color ? ({ '--sw': color } as React.CSSProperties) : undefined} onClick={() => set({ bg: val })} />
            ))}
            <input type="color" className="sw" aria-label={ui.custom} title={ui.custom} data-on={!!custom} value={custom ? look.bg : '#f4e9dc'} onChange={(e) => set({ bg: e.target.value })} />
          </div>
          {!look.bg && format === 'jpeg' && <p className="hint">{ui.cgJpgWhite}</p>}
        </div>
        <div className="field">
          <span className="lbl" id="cgw">{ui.width}</span>
          <div className="seg" role="radiogroup" aria-labelledby="cgw">
            {WIDTHS.map((w) => <button key={w} type="button" role="radio" aria-checked={outW === w} onClick={() => set({ width: w })}>{w}</button>)}
          </div>
        </div>
        <div className="field">
          <span className="lbl" id="cgf">{ui.format}</span>
          <div className="seg" role="radiogroup" aria-labelledby="cgf">
            {FORMATS.map(([f, label]) => <button key={f} type="button" role="radio" aria-checked={format === f} onClick={() => setFormat(f)}>{label}</button>)}
          </div>
        </div>
        {format !== 'png' && (
          <div className="field">
            <label htmlFor="cgq">{ui.quality}<output>{look.quality}</output></label>
            <input id="cgq" type="range" min={1} max={100} value={look.quality} onChange={(e) => set({ quality: +e.target.value })} />
          </div>
        )}
        <p className="engine out">{ui.outputSize}: <b>{Math.round(frame.width * scale)}×{Math.round(frame.height * scale)}</b> {ui.px}</p>
        {fit < 1 && <p className="engine">{ui.scaledDown}</p>}
        <button className="btn primary wide" disabled={busy} onClick={() => void download()}>
          {busy ? <><Loader2 className="spin" size={18} />{ui.exporting}</> : <><Download size={17} />{ui.download}</>}
        </button>
        <button className="btn ghost" onClick={() => drop(() => true)}><Trash2 size={16} />{ui.clear}</button>
        <p className="priv"><ShieldCheck size={16} />{ui.privacyNote}</p>
      </aside>
    </div>
  );
}
