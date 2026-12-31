import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ArrowUpDown, Captions, ChevronLeft, ChevronRight, Download, GripVertical, Loader2, Minus, Plus, RotateCcw, ScrollText, ShieldCheck, SlidersHorizontal, Trash2, X } from 'lucide-react';
import {
  canvasScale, chainOrder, convertFile, findJoint, joinedParts, limitScale, loadImage, moveItem, profileImage, renderParts, subtitleParts,
  type Joint, type LoadedImage, type OutputFormat, type RowProfile,
} from '@core';
import Dropzone from './Dropzone';
import { useAnnounce } from '../lib/announce';
import { saveBlob } from '../lib/download';
import { useEngine } from '../lib/useEngine';
import { numberIn, oneOf, usePersisted } from '../lib/usePersisted';
import { useReorder } from '../lib/useReorder';
import type { Dict } from '../i18n';

interface Item { id: number; name: string; img: LoadedImage }
type Mode = 'overlap' | 'subtitle';
type Cut = Pick<Joint, 'end' | 'start'>;
const FORMATS: [OutputFormat, string][] = [['png', 'PNG'], ['jpeg', 'JPG'], ['webp', 'WebP']];
/** Longest side per format: WebP allows no more, the others stop at what every browser can draw. */
const maxSide = (f: OutputFormat) => (f === 'webp' ? 16383 : 32767);
/** Every picture is compared with every other one to sort them, so not for more than this. */
const MAX_SORT = 20;
let seq = 0;
const fmt = (s: string, vars: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));
const pause = () => new Promise((r) => setTimeout(r));
/** What the preview shows: the decoded file (HEIC and the like included). */
const srcOf = (img: LoadedImage) => (img.source as HTMLImageElement).src;

export default function StitchTool({ ui }: { ui: Dict['ui'] }) {
  const [items, setItems] = useState<Item[]>([]);
  const [mode, setMode] = usePersisted<Mode>('stitch.mode', 'overlap', oneOf<Mode>(['overlap', 'subtitle']));
  const [strip, setStrip] = usePersisted('stitch.strip', 18, numberIn(4, 60));
  const [below, setBelow] = usePersisted('stitch.below', 0, numberIn(0, 40));
  const [format, setFormat] = usePersisted<OutputFormat>('stitch.format', 'png', oneOf(FORMATS.map((f) => f[0])));
  const [quality, setQuality] = usePersisted('stitch.quality', 90, numberIn(1, 100));
  const [marks, setMarks] = useState(true);
  const [found, setFound] = useState<Record<string, Joint>>({});
  const [manual, setManual] = useState<Record<string, Cut>>({});
  const [sel, setSel] = useState<string | null>(null);
  const [looking, setLooking] = useState(false);
  const [sorted, setSorted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const view = useRef<HTMLDivElement>(null);
  const profiles = useRef(new Map<string, RowProfile>());
  const joints = useRef(new Map<string, Joint>());
  /** New pictures arrived and nobody has moved one since: they may be put in order. */
  const maySort = useRef(false);
  const all = useRef<Item[]>([]);
  all.current = items;
  useEngine(format);
  useAnnounce(looking || busy, ui.processing, items.length > 1 ? ui.srDone : '');
  useEffect(() => () => all.current.forEach((i) => i.img.close()), []);

  // All pictures are scaled to the widest one.
  const width = Math.max(1, ...items.map((i) => i.img.width));
  const heights = items.map((i) => Math.max(1, Math.round((i.img.height * width) / i.img.width)));
  const key = (a: Item, b: Item) => `${a.id}-${b.id}@${width}`;

  // Look for the overlaps, picture by picture so the page stays responsive.
  useEffect(() => {
    if (mode !== 'overlap' || items.length < 2) { setLooking(false); return; }
    let stop = false;
    const profile = async (it: Item) => {
      const k = `${it.id}@${width}`;
      let p = profiles.current.get(k);
      if (!p) { p = profileImage(it.img, width); profiles.current.set(k, p); await pause(); }
      return p;
    };
    const joint = async (a: Item, b: Item) => {
      let j = joints.current.get(key(a, b));
      if (!j) {
        const [pa, pb] = [await profile(a), await profile(b)];
        if (stop) return undefined;
        j = findJoint(pa, pb);
        joints.current.set(key(a, b), j);
        await pause();
      }
      return j;
    };
    void (async () => {
      setLooking(true);
      try {
        const next: Record<string, Joint> = {};
        for (let i = 0; i + 1 < items.length; i++) {
          const j = await joint(items[i]!, items[i + 1]!);
          if (stop || !j) return;
          next[key(items[i]!, items[i + 1]!)] = j;
        }
        if (maySort.current && items.length <= MAX_SORT && Object.values(next).some((j) => !j.found)) {
          const n = items.length, score = Array.from({ length: n }, () => new Array<number>(n).fill(0));
          for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (i !== j) {
            const r = await joint(items[i]!, items[j]!);
            if (stop || !r) return;
            score[i]![j] = r.score;
          }
          const order = chainOrder(n, (i, j) => score[i]![j]!);
          if (order) { maySort.current = false; setSorted(true); setItems(order.map((i) => items[i]!)); return; }
        }
        maySort.current = false;
        setFound(next);
        setLooking(false);
      } catch (e) {
        console.error(e);
        if (!stop) { setLooking(false); setError(ui.failed); }
      }
    })();
    return () => { stop = true; };
  }, [items, width, mode]); // eslint-disable-line

  const pairs = items.slice(1).map((b, i) => {
    const k = key(items[i]!, b), auto = found[k];
    return { k, auto, cut: manual[k] ?? auto ?? { end: heights[i]!, start: 0 }, manual: !!manual[k] };
  });
  const parts = mode === 'subtitle' ? subtitleParts(heights, strip / 100, below / 100) : joinedParts(heights, pairs.map((p) => p.cut));
  const height = parts.reduce((s, p) => s + p.bottom - p.top, 0);
  const scale = useMemo(() => {
    const k = limitScale(width, height, maxSide(format));
    return k * canvasScale(width * k, height * k);
  }, [width, height, format]);
  const cur = mode === 'overlap' ? pairs.findIndex((p) => p.k === sel) : -1;

  // Bring the chosen joint into view, inside the preview only.
  useEffect(() => {
    const box = view.current, m = box?.querySelector<HTMLElement>('.ls-mark.on');
    if (box && m) box.scrollTop += m.getBoundingClientRect().top - box.getBoundingClientRect().top - box.clientHeight / 2;
  }, [sel]);

  const add = async (files: File[]) => {
    setError('');
    const loaded = await Promise.all(files.map(async (f) => {
      try { return { id: ++seq, name: f.name, img: await loadImage(f) }; } catch (e) { console.error(e); return null; }
    }));
    const ok = loaded.filter((x): x is Item => !!x);
    if (!ok.length) return;
    maySort.current = true;
    setSorted(false);
    setItems((p) => [...p, ...ok]);
  };
  const drop = (ids: Set<number>) => {
    for (const it of items) if (ids.has(it.id)) {
      it.img.close();
      for (const k of profiles.current.keys()) if (k.startsWith(`${it.id}@`)) profiles.current.delete(k);
    }
    setSorted(false);
    setItems((p) => p.filter((i) => !ids.has(i.id)));
  };
  const move = (from: number, to: number) => { maySort.current = false; setSorted(false); setItems((p) => moveItem(p, from, to)); };
  const { tileProps, tileClass } = useReorder(move);
  const setCut = (c: Partial<Cut>) => { const p = pairs[cur]; if (p) setManual((m) => ({ ...m, [p.k]: { end: p.cut.end, start: p.cut.start, ...c } })); };

  const download = async () => {
    setBusy(true); setError('');
    try {
      const c = renderParts(items.map((i) => i.img), parts, width, scale);
      const png = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('export'))), 'image/png'));
      c.width = c.height = 0;
      const r = format === 'png' ? { blob: png, extension: 'png' }
        : await convertFile(new File([png], 'long.png', { type: 'image/png' }), { format, quality: quality / 100 });
      saveBlob(r.blob, `long-screenshot.${r.extension}`);
    } catch (e) { console.error(e); setError(ui.failed); }
    finally { setBusy(false); }
  };

  if (!items.length) return <Dropzone onFiles={add} ui={ui} />;

  const modes: [Mode, string, typeof Captions][] = [['overlap', ui.lsOverlap, ScrollText], ['subtitle', ui.lsSubtitle, Captions]];
  const missing = pairs.some((p) => p.auto && !p.auto.found && !p.manual);
  const slider = (id: string, label: string, value: number, min: number, max: number, set: (v: number) => void) => (
    <div className="field">
      <label htmlFor={id}>{label}<output>{value} {ui.px}</output></label>
      <div className="ls-fine">
        <button type="button" className="iconbtn" aria-label={fmt(ui.lsLess, { label })} disabled={value <= min} onClick={() => set(value - 1)}><Minus size={15} /></button>
        <input id={id} type="range" min={min} max={max} value={value} onChange={(e) => set(+e.target.value)} />
        <button type="button" className="iconbtn" aria-label={fmt(ui.lsMorePx, { label })} disabled={value >= max} onClick={() => set(value + 1)}><Plus size={15} /></button>
      </div>
    </div>
  );

  return (
    <div className="work img-first">
      <div className="col">
        {error && <p className="gf-error" role="alert"><AlertCircle size={16} />{error}</p>}
        <div className="stagewrap checker ls-stage" aria-busy={looking}>
          <div className="ls-view" ref={view} tabIndex={0} role="group" aria-label={ui.preview}>
            <div className="ls-long" style={{ maxWidth: Math.min(width, 560) }}>
              {items.map((it, i) => {
                const { top, bottom } = parts[i]!, h = bottom - top, p = pairs[i - 1];
                return (
                  <div key={it.id} className="ls-part" style={{ aspectRatio: `${width} / ${Math.max(h, 0.01)}` }}>
                    {h > 0 && <div className="ls-clip"><img src={srcOf(it.img)} alt={it.name} draggable={false} style={{ height: `${(heights[i]! / h) * 100}%`, top: `${(-top / h) * 100}%` }} /></div>}
                    {p && marks && mode === 'overlap' && !looking && (
                      <button type="button" className={`ls-mark${sel === p.k ? ' on' : ''}${p.auto?.found || p.manual ? '' : ' none'}`} aria-pressed={sel === p.k} aria-label={fmt(ui.lsSeam, { a: i, b: i + 1 })} onClick={() => setSel(sel === p.k ? null : p.k)}><span>{i} | {i + 1}</span></button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
          {looking && <div className="dl"><Loader2 className="spin" size={26} /><strong>{ui.lsWorking}</strong></div>}
        </div>
        <ul className="tiles" aria-label={ui.dragHint}>
          {items.map((it, i) => (
            <li key={it.id} {...tileProps(i)} className={`thumbtile${tileClass(i)}`} title={it.name}>
              <div className="tt-img checker"><img src={srcOf(it.img)} alt={it.name} draggable={false} /></div>
              <span className="tt-n">{i + 1}</span>
              <GripVertical className="tt-grip" size={14} aria-hidden />
              <div className="tt-act">
                <button type="button" className="iconbtn" aria-label={`${ui.moveEarlier}: ${it.name}`} title={ui.moveEarlier} disabled={i === 0} onClick={() => move(i, i - 1)}><ChevronLeft size={15} /></button>
                <button type="button" className="iconbtn" aria-label={`${ui.remove}: ${it.name}`} title={ui.remove} onClick={() => drop(new Set([it.id]))}><X size={15} /></button>
                <button type="button" className="iconbtn" aria-label={`${ui.moveLater}: ${it.name}`} title={ui.moveLater} disabled={i === items.length - 1} onClick={() => move(i, i + 1)}><ChevronRight size={15} /></button>
              </div>
            </li>
          ))}
          <li className="thumbtile add"><Dropzone onFiles={add} ui={ui} compact /></li>
        </ul>
        {sorted && <p className="engine" role="status"><ArrowUpDown size={15} />{ui.lsSorted}</p>}
      </div>

      <aside className="panel" aria-label={ui.settings}>
        <h2><SlidersHorizontal size={17} />{ui.settings}</h2>
        <div className="field">
          <span className="lbl" id="lm">{ui.lsMode}</span>
          <div className="seg" role="radiogroup" aria-labelledby="lm">
            {modes.map(([id, label, Icon]) => <button key={id} type="button" role="radio" aria-checked={mode === id} onClick={() => setMode(id)}><Icon size={15} />{label}</button>)}
          </div>
          {items.length < 2 && <p className="hint">{mode === 'overlap' ? ui.lsMore : ui.lsMoreSub}</p>}
        </div>
        {mode === 'subtitle' ? (
          <>
            <div className="field">
              <label htmlFor="lh">{ui.lsStrip}<output>{strip}%</output></label>
              <input id="lh" type="range" min={4} max={60} value={strip} onChange={(e) => setStrip(+e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="lb">{ui.lsBelow}<output>{below}%</output></label>
              <input id="lb" type="range" min={0} max={40} value={below} onChange={(e) => setBelow(+e.target.value)} />
            </div>
          </>
        ) : pairs.length > 0 && (
          <div className="field">
            <span className="lbl">{ui.lsSeams}</span>
            <ul className="ls-joints">
              {pairs.map((p, i) => {
                const none = p.auto && !p.auto.found && !p.manual;
                return (
                  <li key={p.k}>
                    <button type="button" aria-expanded={cur === i} className={none ? 'none' : ''} onClick={() => setSel(cur === i ? null : p.k)}>
                      <b>{i + 1} → {i + 2}</b>
                      <span>{p.manual ? ui.lsManual : looking || !p.auto ? '…' : none ? <><AlertCircle size={14} />{ui.lsNone}</> : fmt(ui.lsRemoved, { n: heights[i]! - p.cut.end + p.cut.start })}</span>
                    </button>
                    {cur === i && !looking && (
                      <div className="ls-edit">
                        {slider('lu', fmt(ui.lsUpper, { n: i + 1 }), Math.round(p.cut.end), parts[i]!.top, heights[i]!, (end) => setCut({ end }))}
                        {slider('ll', fmt(ui.lsLower, { n: i + 2 }), Math.round(p.cut.start), 0, heights[i + 1]!, (start) => setCut({ start }))}
                        {p.manual && <button type="button" className="btn" onClick={() => setManual(({ [p.k]: _, ...rest }) => rest)}><RotateCcw size={15} />{ui.lsAuto}</button>}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            {missing && !looking && <p className="hint bad">{ui.lsNoneHint}</p>}
          </div>
        )}
        {mode === 'overlap' && pairs.length > 0 && <label className="check"><input type="checkbox" checked={marks} onChange={(e) => setMarks(e.target.checked)} />{ui.lsMarks}</label>}
        <div className="field">
          <span className="lbl" id="lf">{ui.format}</span>
          <div className="seg" role="radiogroup" aria-labelledby="lf">
            {FORMATS.map(([f, label]) => <button key={f} type="button" role="radio" aria-checked={format === f} onClick={() => setFormat(f)}>{label}</button>)}
          </div>
        </div>
        {format !== 'png' && (
          <div className="field">
            <label htmlFor="lq">{ui.quality}<output>{quality}</output></label>
            <input id="lq" type="range" min={1} max={100} value={quality} onChange={(e) => setQuality(+e.target.value)} />
          </div>
        )}
        <p className="engine out">{ui.outputSize}: <b>{Math.round(width * scale)}×{Math.round(height * scale)}</b> {ui.px}</p>
        {scale < 1 && <p className="engine">{ui.scaledDown}</p>}
        <button className="btn primary wide" disabled={busy || looking || height < 1} onClick={() => void download()}>
          {busy ? <><Loader2 className="spin" size={18} />{ui.exporting}</> : <><Download size={17} />{ui.download}</>}
        </button>
        <button className="btn ghost" onClick={() => drop(new Set(items.map((i) => i.id)))}><Trash2 size={16} />{ui.clear}</button>
        <p className="priv"><ShieldCheck size={16} />{ui.privacyNote}</p>
      </aside>
    </div>
  );
}
