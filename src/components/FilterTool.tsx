import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Eye, Loader2, RotateCcw, ShieldCheck, SlidersHorizontal, Square, Trash2, WandSparkles, X } from 'lucide-react';
import {
  applyTone, autoLevels, convertFile, FILTER_IDS, FILTERS, isAbort, isAnimated, isNeutral, loadImage, makeZip, NEUTRAL, replaceExtension, TONE_KEYS, toneMin,
  type FilterId, type Levels, type OutputFormat, type Tone, type ToneSpec,
} from '@core';
import Dropzone from './Dropzone';
import { useAnnounce } from '../lib/announce';
import { saveBlob } from '../lib/download';
import { useEngine } from '../lib/useEngine';
import { merged, numberIn, oneOf, usePersisted } from '../lib/usePersisted';
import type { Dict } from '../i18n';

/** `small`: the pixels the preview is made from; `tiny`: those of the filter buttons. */
interface Item { id: number; file: File; thumb: string; small: ImageData; tiny: ImageData; levels: Levels; moving: boolean }
type Fmt = 'original' | 'png' | 'jpeg' | 'webp';
const PREVIEW = 1100, TINY = 120;
const SPEC: ToneSpec = { filter: 'none', strength: 100, auto: false, tone: NEUTRAL };
let seq = 0;

/** HEIC and other types browsers can't write become JPG, drawings and GIFs PNG. */
const originalFormat = (f: File): OutputFormat =>
  /webp$/.test(f.type) ? 'webp' : /avif$/.test(f.type) ? 'avif' : /(png|gif|svg\+xml|bmp|icon)$/.test(f.type) ? 'png' : 'jpeg';

const copyOf = (p: ImageData) => new ImageData(new Uint8ClampedArray(p.data), p.width, p.height);
const checkTone = merged(NEUTRAL);
const checkSpec = (v: unknown): ToneSpec | undefined => {
  const s = merged<ToneSpec>(SPEC)(v);
  return s && { ...s, filter: FILTER_IDS.includes(s.filter) ? s.filter : 'none', strength: numberIn(0, 100)(s.strength) ?? 100, tone: checkTone(s.tone) ?? NEUTRAL };
};

async function open(file: File): Promise<Item> {
  const img = await loadImage(file);
  try {
    const draw = (max: number) => {
      const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
      const g = c.getContext('2d', { willReadFrequently: true })!;
      g.imageSmoothingQuality = 'high';
      g.drawImage(img.source, 0, 0, c.width, c.height);
      return { c, data: g.getImageData(0, 0, c.width, c.height) };
    };
    const { c, data: small } = draw(PREVIEW), tiny = draw(TINY).data;
    // The thumbnail from our own copy: HEIC files can't be shown directly.
    const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/png'));
    return { id: ++seq, file, thumb: URL.createObjectURL(blob ?? file), small, tiny, levels: autoLevels(small.data), moving: await isAnimated(file) };
  } finally { img.close(); }
}

function FilterButton({ item, id, label, on, pick }: { item: Item; id: FilterId; label: string; on: boolean; pick: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = canvas.current!, p = copyOf(item.tiny);
    applyTone(p, { ...SPEC, filter: id });
    c.width = p.width; c.height = p.height;
    c.getContext('2d')!.putImageData(p, 0, 0);
  }, [item, id]);
  return <button type="button" role="radio" aria-checked={on} onClick={pick}><canvas ref={canvas} aria-hidden /><span>{label}</span></button>;
}

export default function FilterTool({ ui }: { ui: Dict['ui'] }) {
  const [items, setItems] = useState<Item[]>([]);
  const [sel, setSel] = useState<number | null>(null);
  const [spec, setSpec] = usePersisted<ToneSpec>('filters.spec', SPEC, checkSpec);
  const [fmt, setFmt] = usePersisted<Fmt>('filters.format', 'original', oneOf<Fmt>(['original', 'jpeg', 'png', 'webp']));
  const [quality, setQuality] = usePersisted('filters.quality', 92, numberIn(1, 100));
  const [before, setBefore] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [failed, setFailed] = useState<string[]>([]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const abort = useRef<AbortController | null>(null);
  useAnnounce(!!progress, ui.exporting, '');

  const cur = items.find((i) => i.id === sel) ?? items[0];
  const formatOf = (i: Item) => (fmt === 'original' ? originalFormat(i.file) : fmt);
  useEngine(cur ? formatOf(cur) : 'jpeg');
  const neutral = isNeutral(spec);
  const set = (x: Partial<ToneSpec>) => { setSpec((p) => ({ ...p, ...x })); setBefore(false); };

  useEffect(() => {
    const c = canvas.current;
    if (!c || !cur) return;
    const f = requestAnimationFrame(() => {
      const p = before ? cur.small : copyOf(cur.small);
      if (!before) applyTone(p, spec, cur.levels);
      if (c.width !== p.width || c.height !== p.height) { c.width = p.width; c.height = p.height; }
      c.getContext('2d')!.putImageData(p, 0, 0);
    });
    return () => cancelAnimationFrame(f);
  }, [cur, spec, before]);

  const live = useRef(items);
  live.current = items;
  useEffect(() => () => { live.current.forEach((i) => URL.revokeObjectURL(i.thumb)); abort.current?.abort(); }, []);

  const add = async (files: File[]) => {
    const bad: string[] = [];
    // One at a time: a dozen camera photos open at once is more than a phone can hold.
    for (const f of files) {
      try { const it = await open(f); setItems((p) => [...p, it]); } catch { bad.push(f.name); }
    }
    setFailed(bad);
  };
  const remove = (it: Item) => { URL.revokeObjectURL(it.thumb); setItems((p) => p.filter((i) => i !== it)); setFailed([]); };
  const clear = () => { items.forEach((i) => URL.revokeObjectURL(i.thumb)); setItems([]); setFailed([]); };

  const download = async () => {
    const ac = new AbortController();
    abort.current = ac;
    setFailed([]);
    setProgress({ done: 0, total: items.length });
    const outs: { blob: Blob; name: string }[] = [], bad: string[] = [];
    try {
      for (const it of items) {
        try {
          const r = await convertFile(it.file, { format: formatOf(it), quality: quality / 100, tone: spec, signal: ac.signal });
          outs.push({ blob: r.blob, name: replaceExtension(it.file.name, `edited.${r.extension}`) });
        } catch (e) { if (isAbort(e)) throw e; console.error(e); bad.push(it.file.name); }
        setProgress((p) => p && { ...p, done: p.done + 1 });
      }
      if (outs.length === 1) saveBlob(outs[0]!.blob, outs[0]!.name);
      else if (outs.length) saveBlob(makeZip(await Promise.all(outs.map(async (o) => ({ name: o.name, data: new Uint8Array(await o.blob.arrayBuffer()) })))), 'edited.zip');
      setFailed(bad);
    } catch (e) { if (!isAbort(e)) console.error(e); }
    finally { setProgress(null); abort.current = null; }
  };

  const problems = failed.length > 0 && <p className="engine bad" role="alert">{ui.failed}: {failed.join(', ')}</p>;
  const names = useMemo<Record<FilterId, string>>(() => ({
    none: ui.ftNone, vivid: ui.ftVivid, fresh: ui.ftFresh, warm: ui.ftWarm, cool: ui.ftCool, food: ui.ftFood, film: ui.ftFilm, cinema: ui.ftCinema, vintage: ui.ftVintage, sepia: ui.ftSepia, mono: ui.ftMono, noir: ui.ftNoir,
  }), [ui]);
  if (!cur) return <><Dropzone onFiles={(f) => void add(f)} ui={ui} />{problems}</>;

  const labels: Record<keyof Tone, string> = {
    brightness: ui.toBrightness, contrast: ui.toContrast, highlights: ui.toHighlights, shadows: ui.toShadows, saturation: ui.toSaturation, warmth: ui.toWarmth, tint: ui.toTint, fade: ui.toFade, vignette: ui.toVignette,
  };
  const fmts: [Fmt, string][] = [['original', ui.formatOriginal], ['jpeg', 'JPG'], ['png', 'PNG'], ['webp', 'WebP']];
  const lossy = items.some((i) => formatOf(i) !== 'png');

  return (
    <div className="work img-first">
      <div className="col">
        <div className="stagewrap checker ft-stage">
          <canvas ref={canvas} role="img" aria-label={`${before ? ui.original : ui.preview}: ${cur.file.name}`} />
          <button type="button" className="btn ft-before" aria-pressed={before} disabled={neutral} onClick={() => setBefore(!before)}><Eye size={16} />{ui.original}</button>
        </div>
        <div className="ft-filters" role="radiogroup" aria-label={ui.ftFilter}>
          {FILTER_IDS.map((id) => <FilterButton key={id} item={cur} id={id} label={names[id]} on={spec.filter === id} pick={() => set({ filter: id })} />)}
        </div>
        <ul className="strip">
          {items.map((it) => (
            <li key={it.id} className={it === cur ? 'on' : ''}>
              <button type="button" className="checker" onClick={() => setSel(it.id)} aria-pressed={it === cur} title={it.file.name}><img src={it.thumb} alt={it.file.name} /></button>
              <button type="button" className="x" aria-label={`${ui.remove}: ${it.file.name}`} title={ui.remove} disabled={!!progress} onClick={() => remove(it)}><X size={12} /></button>
            </li>
          ))}
          <li className="add"><Dropzone onFiles={(f) => void add(f)} ui={ui} compact /></li>
        </ul>
        {items.length > 1 && <p className="hint">{ui.ftAll}</p>}
        {items.some((i) => i.moving) && <p className="engine">{ui.ftStill}</p>}
        {problems}
      </div>

      <aside className="panel" aria-label={ui.settings}>
        <h2><SlidersHorizontal size={17} />{ui.settings}</h2>
        {spec.filter !== 'none' && (
          <div className="field">
            <label htmlFor="fts">{names[spec.filter]} · {ui.ftStrength}<output>{spec.strength}%</output></label>
            <input id="fts" type="range" min={0} max={100} value={spec.strength} onChange={(e) => set({ strength: +e.target.value })} />
          </div>
        )}
        <button type="button" className={`btn wide ft-auto${spec.auto ? ' on' : ''}`} aria-pressed={spec.auto} onClick={() => set({ auto: !spec.auto })}><WandSparkles size={16} />{ui.ftAuto}</button>
        <div className="ft-tones">{TONE_KEYS.map((k) => (
          <div className="field" key={k}>
            <label htmlFor={`ft-${k}`}>{labels[k]}<output>{spec.tone[k] > 0 && toneMin(k) < 0 ? '+' : ''}{spec.tone[k]}</output></label>
            <input id={`ft-${k}`} type="range" min={toneMin(k)} max={100} value={spec.tone[k]} onDoubleClick={() => set({ tone: { ...spec.tone, [k]: 0 } })} onChange={(e) => set({ tone: { ...spec.tone, [k]: +e.target.value } })} />
          </div>
        ))}</div>
        <button type="button" className="btn wide" disabled={neutral && spec.filter === 'none'} onClick={() => set(SPEC)}><RotateCcw size={15} />{ui.reset}</button>
        <div className="field">
          <span className="lbl" id="ftf">{ui.format}</span>
          <div className="seg" role="radiogroup" aria-labelledby="ftf">
            {fmts.map(([f, label]) => <button key={f} type="button" role="radio" aria-checked={fmt === f} onClick={() => setFmt(f)}>{label}</button>)}
          </div>
        </div>
        {lossy && (
          <div className="field">
            <label htmlFor="ftq">{ui.quality}<output>{quality}</output></label>
            <input id="ftq" type="range" min={1} max={100} value={quality} onChange={(e) => setQuality(+e.target.value)} />
          </div>
        )}
        {progress ? (
          <>
            <div className="runrow">
              <button className="btn primary wide" disabled><Loader2 className="spin" size={18} />{ui.exporting} {progress.done}/{progress.total}</button>
              <button className="btn" onClick={() => abort.current?.abort()}><Square size={14} fill="currentColor" />{ui.cancel}</button>
            </div>
            <div className="bar-progress" role="progressbar" aria-label={ui.processing} aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.done}><i style={{ width: `${(progress.done / progress.total) * 100}%` }} /></div>
          </>
        ) : <button className="btn primary wide" onClick={() => void download()}><Download size={17} />{items.length > 1 ? ui.downloadAll : ui.download}</button>}
        <button className="btn ghost" disabled={!!progress} onClick={clear}><Trash2 size={16} />{ui.clear}</button>
        <p className="priv"><ShieldCheck size={16} />{ui.privacyNote}</p>
      </aside>
    </div>
  );
}
