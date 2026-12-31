import { useEffect, useRef, useState } from 'react';
import { AlertCircle, Check, Clock, Download, Loader2, Play, SlidersHorizontal, Square, SquareSplitHorizontal, Trash2, X, ShieldCheck } from 'lucide-react';
import { convertFile, convertSmallest, formatBytes, isAbort, isAnimated, makeZip, replaceExtension, sourceSize, type Choice, type OutputFormat } from '@core';
import CompareView from './CompareView';
import Dropzone from './Dropzone';
import { useAnnounce } from '../lib/announce';
import { useEngine } from '../lib/useEngine';
import { numberIn, oneOf, usePersisted } from '../lib/usePersisted';
import { saveBlob } from '../lib/download';
import type { Dict } from '../i18n';

type Mode = 'convert' | 'compress' | 'resize';
interface Item { id: number; file: File; thumb: string; status: 'idle' | 'queued' | 'busy' | 'done' | 'error'; out?: Blob; outName?: string; dims?: string; q?: number; missed?: boolean; /** Auto format: what was picked. */ choice?: Choice; /** A GIF or WebP with several frames. */ moving?: boolean }
/** `auto`: try several, keep the best (compressor). */
type Target = OutputFormat | 'auto';
type Unit = 'KB' | 'MB';
const SIZE_PRESETS: [number, Unit][] = [[100, 'KB'], [200, 'KB'], [500, 'KB'], [1, 'MB']];

const FORMATS: Record<Mode, Target[]> = {
  convert: ['png', 'jpeg', 'webp', 'avif', 'gif', 'ico'],
  compress: ['auto', 'webp', 'avif', 'jpeg', 'png'],
  resize: ['png', 'jpeg', 'webp', 'avif'],
};
/** Longer side SVGs are drawn at, in the converter. */
const SVG_SIZES = [512, 1024, 2048, 4096];
const isSvg = (f: File) => f.type === 'image/svg+xml' || /\.svg$/i.test(f.name);
const LABEL: Record<OutputFormat, string> = { png: 'PNG', jpeg: 'JPG', webp: 'WebP', avif: 'AVIF', gif: 'GIF', ico: 'ICO' };

let seq = 0;

export default function ConvertTool({ mode, ui, initial }: { mode: Mode; ui: Dict['ui']; /** Target preselected (format landing pages). */ initial?: OutputFormat }) {
  const [items, setItems] = useState<Item[]>([]);
  // Settings are remembered per tool; a format page's preselected target wins over the remembered one.
  const preset = initial && FORMATS[mode].includes(initial) ? initial : undefined;
  const [format, setFormat] = usePersisted<Target>(preset ? undefined : `${mode}.format`, preset ?? (mode === 'compress' ? 'webp' : FORMATS[mode][0]!), oneOf(FORMATS[mode]));
  const [quality, setQuality] = usePersisted(`${mode}.quality`, mode === 'compress' ? 75 : 85, numberIn(1, 100));
  const [lossless, setLossless] = usePersisted(`${mode}.lossless`, false, (v) => (typeof v === 'boolean' ? v : undefined));
  const [width, setWidth] = usePersisted(mode === 'resize' ? 'resize.width' : undefined, '', (v) => (typeof v === 'string' ? v : undefined));
  const [height, setHeight] = usePersisted(mode === 'resize' ? 'resize.height' : undefined, '', (v) => (typeof v === 'string' ? v : undefined));
  const [svgSize, setSvgSize] = usePersisted(mode === 'convert' ? 'convert.svgSize' : undefined, 1024, oneOf(SVG_SIZES));
  const [busy, setBusy] = useState(false);
  const [bySize, setBySize] = usePersisted(mode === 'compress' ? 'compress.bySize' : undefined, false, (v) => (typeof v === 'boolean' ? v : undefined));
  const [size, setSize] = usePersisted(mode === 'compress' ? 'compress.size' : undefined, '200', (v) => (typeof v === 'string' ? v : undefined));
  const [unit, setUnit] = usePersisted<Unit>(mode === 'compress' ? 'compress.unit' : undefined, 'KB', oneOf<Unit>(['KB', 'MB']));
  const abort = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState({ total: 0, finished: 0 });
  useAnnounce(busy, ui.processing, items.some((i) => i.status === 'error') ? ui.srErrors : items.some((i) => i.out) ? ui.srDone : '');
  const engine = useEngine(format === 'auto' ? 'webp' : format);
  /** The finished file shown against its original. */
  const [comparing, setComparing] = useState<number | null>(null);
  const shown = items.find((i) => i.id === comparing)?.out;
  const [outUrl, setOutUrl] = useState<{ blob: Blob; url: string } | null>(null);
  useEffect(() => {
    if (!shown) return setOutUrl(null);
    const url = URL.createObjectURL(shown);
    setOutUrl({ blob: shown, url });
    return () => URL.revokeObjectURL(url);
  }, [shown]);

  // Preset from /convert?to=webp
  useEffect(() => {
    const to = new URLSearchParams(location.search).get('to') as Target | null;
    if (to && FORMATS[mode].includes(to)) setFormat(to);
  }, [mode]);

  // Changing settings invalidates finished results.
  useEffect(() => {
    setItems((p) => p.map((i) => (i.status === 'done' || i.status === 'error' ? { id: i.id, file: i.file, thumb: i.thumb, moving: i.moving, status: 'idle' } : i)));
  }, [format, quality, lossless, width, height, bySize, size, unit, svgSize]);

  const add = (files: File[]) => {
    const fresh = files.map((file) => ({ id: ++seq, file, thumb: URL.createObjectURL(file), status: 'idle' as const }));
    setItems((p) => [...p, ...fresh]);
    for (const { id, file } of fresh) void isAnimated(file).then((moving) => moving && patch(id, { moving }), () => {});
  };
  const patch = (id: number, x: Partial<Item>) => setItems((p) => p.map((i) => (i.id === id ? { ...i, ...x } : i)));
  const remove = (id: number) => setItems((p) => { p.find((i) => i.id === id && URL.revokeObjectURL(i.thumb)); return p.filter((i) => i.id !== id); });
  const clear = () => { items.forEach((i) => URL.revokeObjectURL(i.thumb)); setItems([]); };

  const maxBytes = mode === 'compress' && bySize && +size > 0 ? Math.round(+size * (unit === 'MB' ? 1024 * 1024 : 1024)) : undefined;

  const run = async () => {
    const todo = items.filter((i) => i.status !== 'done');
    const ac = new AbortController();
    abort.current = ac;
    setBusy(true);
    setProgress({ total: todo.length, finished: 0 });
    todo.forEach((it) => patch(it.id, { status: 'queued' }));
    await Promise.all(todo.map(async (it) => {
      try {
        if (format === 'auto') {
          const r = await convertSmallest(it.file, { quality: quality / 100, maxBytes, signal: ac.signal, onStart: () => patch(it.id, { status: 'busy' }) });
          patch(it.id, {
            status: 'done', out: r.blob, outName: r.choice === 'original' ? it.file.name : replaceExtension(it.file.name, r.extension), dims: `${r.width}×${r.height}`,
            choice: r.choice, q: maxBytes && r.quality !== undefined && r.choice !== 'lossless' ? Math.round(r.quality * 100) : undefined, missed: r.fits === false,
          });
          return;
        }
        const r = await convertFile(it.file, {
          format, quality: quality / 100, lossless: format === 'webp' && lossless,
          width: mode === 'resize' && width ? +width : undefined,
          height: mode === 'resize' && height ? +height : undefined,
          maxBytes,
          svgSize: mode === 'convert' && format !== 'ico' ? svgSize : undefined,
          signal: ac.signal,
          onStart: () => patch(it.id, { status: 'busy' }),
        });
        patch(it.id, {
          status: 'done', out: r.blob, outName: replaceExtension(it.file.name, r.extension), dims: `${r.width}×${r.height}`,
          q: maxBytes && format !== 'png' ? Math.round((r.quality ?? 0) * 100) : undefined, missed: r.fits === false,
        });
      } catch (e) {
        if (isAbort(e)) { patch(it.id, { status: 'idle' }); return; }
        console.error(e);
        patch(it.id, { status: 'error' });
      } finally {
        setProgress((p) => ({ ...p, finished: p.finished + 1 }));
      }
    }));
    abort.current = null;
    setBusy(false);
  };
  const cancel = () => abort.current?.abort();

  const downloadAll = async () => {
    const files = await Promise.all(items.filter((i) => i.out).map(async (i) => ({ name: i.outName!, data: new Uint8Array(await i.out!.arrayBuffer()) })));
    saveBlob(makeZip(files), 'pic-toolkit.zip');
  };

  if (!items.length) return <Dropzone onFiles={add} ui={ui} />;

  const done = items.filter((i) => i.out);
  const cmp = items.find((i) => i.id === comparing && i.out && i.out === outUrl?.blob);
  const picked: Record<Choice, string> = { original: ui.autoKept, lossless: ui.autoLossless, webp: 'WebP', avif: 'AVIF' };
  const lossy = format === 'auto' || format === 'jpeg' || format === 'webp' || format === 'avif';
  /** Lossless WebP: no quality to choose. */
  const exact = format === 'webp' && lossless;
  const runLabel = mode === 'convert' ? ui.runConvert : mode === 'compress' ? ui.runCompress : ui.runResize;

  return (
    <div className="work">
      <div className="col">
        {cmp && outUrl && <CompareView diff ui={ui} before={{ src: cmp.thumb, name: cmp.file.name }} after={{ src: outUrl.url, name: cmp.outName! }} />}
        <ul className="files">
          {items.map((it) => {
            const before = sourceSize(it.file);
            const delta = it.out ? Math.round((it.out.size / before - 1) * 100) : 0;
            return (
              <li className="file" key={it.id}>
                <div className="th checker"><img src={it.thumb} alt="" /></div>
                <div className="info">
                  <p className="name" title={it.outName ?? it.file.name}>{it.outName ?? it.file.name}</p>
                  <p className="meta">
                    {it.out ? <><span>{formatBytes(before)}</span>→<b>{formatBytes(it.out.size)}</b>
                      <span className={`badge${delta > 0 ? ' up' : ''}`}>{delta > 0 ? '+' : ''}{delta}%</span>{it.dims && <span>{it.dims}</span>}
                      {it.q !== undefined && <span>{ui.qualityUsed.replace('{q}', String(it.q))}</span>}
                      {it.choice && <span>{picked[it.choice]}</span>}
                      {it.missed && <span className="bad">{ui.notReached}</span>}</>
                      : it.status === 'error' ? <span className="bad">{ui.failed}</span>
                      : <span>{formatBytes(before)}</span>}
                  </p>
                </div>
                {it.status === 'queued' && <span className="wait"><Clock size={14} />{ui.waiting}</span>}
                {it.status === 'busy' && <Loader2 className="spin" size={20} aria-label={ui.processing} />}
                {it.status === 'error' && <AlertCircle className="bad" size={20} />}
                {it.out && <>
                  <Check size={18} color="var(--ok)" aria-hidden />
                  <button className={`iconbtn${cmp === it ? ' on' : ''}`} title={ui.cmpSlider} aria-label={ui.cmpSlider} aria-pressed={cmp === it} onClick={() => setComparing(cmp === it ? null : it.id)}><SquareSplitHorizontal size={18} /></button>
                  <button className="iconbtn" title={ui.download} aria-label={ui.download} onClick={() => saveBlob(it.out!, it.outName!)}><Download size={18} /></button>
                </>}
                {it.status !== 'busy' && it.status !== 'queued' && <button className="iconbtn" title={ui.remove} aria-label={ui.remove} onClick={() => remove(it.id)}><X size={18} /></button>}
              </li>
            );
          })}
        </ul>
        <Dropzone onFiles={add} ui={ui} compact />
      </div>

      <aside className="panel" aria-label={ui.settings}>
        <h2><SlidersHorizontal size={17} />{ui.settings}</h2>
        <div className="field">
          {/* Next to the title: on a line of its own it would push the options below down and up again, under the pointer. */}
          <div className="lbl"><span id="fmt">{ui.format}</span>{engine === 'loading' && <span className="engine"><Loader2 className="spin" size={14} />{ui.loadingEncoder}</span>}</div>
          <div className="seg" role="radiogroup" aria-labelledby="fmt">
            {FORMATS[mode].map((f) => (
              <button key={f} type="button" role="radio" aria-checked={format === f} onClick={() => setFormat(f)}>{f === 'auto' ? ui.autoFormat : LABEL[f]}</button>
            ))}
          </div>
          {format === 'auto' && <p className="hint">{ui.autoHint}</p>}
          {format !== 'auto' && format !== 'webp' && format !== 'gif' && items.some((i) => i.moving) && <p className="hint">{ui.animFirst}</p>}
          {engine === 'error' && <p className="engine bad"><AlertCircle size={14} />{ui.engineError}</p>}
        </div>
        {mode === 'convert' && format !== 'ico' && items.some((i) => isSvg(i.file)) && (
          // Vectors have no pixel size of their own: choose how big to draw them.
          <div className="field">
            <span className="lbl" id="svgz">{ui.svgSize}</span>
            <div className="seg" role="radiogroup" aria-labelledby="svgz">
              {SVG_SIZES.map((s) => <button key={s} type="button" role="radio" aria-checked={svgSize === s} onClick={() => setSvgSize(s)}>{s}</button>)}
            </div>
          </div>
        )}
        {mode === 'compress' && (
          <div className="field">
            <span className="lbl" id="cby">{ui.compressBy}</span>
            <div className="seg" role="radiogroup" aria-labelledby="cby">
              <button type="button" role="radio" aria-checked={!bySize} onClick={() => setBySize(false)}>{ui.byQuality}</button>
              <button type="button" role="radio" aria-checked={bySize} onClick={() => setBySize(true)}>{ui.bySize}</button>
            </div>
          </div>
        )}
        {mode === 'compress' && bySize ? (
          <div className="field">
            <label htmlFor="ms">{ui.maxSize}</label>
            <div className="sizebox">
              <input id="ms" type="number" min={1} step="any" inputMode="decimal" value={size} onChange={(e) => setSize(e.target.value)} />
              <div className="seg" role="radiogroup" aria-label={ui.maxSize}>
                {(['KB', 'MB'] as Unit[]).map((u) => <button key={u} type="button" role="radio" aria-checked={unit === u} onClick={() => setUnit(u)}>{u}</button>)}
              </div>
            </div>
            <div className="szchips">
              {SIZE_PRESETS.map(([n, u]) => (
                <button key={n + u} type="button" className={`szchip${+size === n && unit === u ? ' on' : ''}`} onClick={() => { setSize(String(n)); setUnit(u); }}>{n} {u}</button>
              ))}
            </div>
            <p className="hint">{format === 'png' ? ui.pngSizeHint : ui.sizeHint}</p>
          </div>
        ) : lossy && (
          <>
            {!exact && (
              <div className="field">
                <label htmlFor="q">{ui.quality}<output>{quality}</output></label>
                <input id="q" type="range" min={1} max={100} value={quality} onChange={(e) => setQuality(+e.target.value)} />
              </div>
            )}
            {format === 'webp' && (
              <>
                <label className="check"><input type="checkbox" checked={lossless} onChange={(e) => setLossless(e.target.checked)} />{ui.lossless}</label>
                {lossless && <p className="hint">{ui.losslessHint}</p>}
              </>
            )}
          </>
        )}
        {mode === 'resize' && (
          <div className="field">
            <div className="num">
              <label>{ui.width}<input type="number" min={1} inputMode="numeric" value={width} placeholder={ui.keep} onChange={(e) => setWidth(e.target.value)} /><span>{ui.px}</span></label>
              <label>{ui.height}<input type="number" min={1} inputMode="numeric" value={height} placeholder={ui.keep} onChange={(e) => setHeight(e.target.value)} /><span>{ui.px}</span></label>
            </div>
          </div>
        )}
        {busy ? (
          <div className="runrow">
            <button className="btn primary wide" disabled><Loader2 className="spin" size={18} color="currentColor" />{ui.processing} {progress.finished}/{progress.total}</button>
            <button className="btn" onClick={cancel} title={ui.cancel}><Square size={14} fill="currentColor" />{ui.cancel}</button>
          </div>
        ) : (
          <button className="btn primary wide" disabled={items.every((i) => i.status === 'done') || (mode === 'compress' && bySize && !maxBytes)} onClick={run}>
            <Play size={16} fill="currentColor" />{runLabel}
          </button>
        )}
        {busy && <div className="bar-progress" role="progressbar" aria-label={ui.processing} aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.finished}><i style={{ width: `${(progress.finished / Math.max(1, progress.total)) * 100}%` }} /></div>}
        {done.length > 1 && <button className="btn wide" onClick={downloadAll}><Download size={17} />{ui.downloadAll}</button>}
        {done.length === 1 && <button className="btn wide" onClick={() => saveBlob(done[0]!.out!, done[0]!.outName!)}><Download size={17} />{ui.download}</button>}
        <button className="btn ghost" onClick={clear}><Trash2 size={16} />{ui.clear}</button>
        <p className="priv"><ShieldCheck size={16} />{ui.privacyNote}</p>
      </aside>
    </div>
  );
}
