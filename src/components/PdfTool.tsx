import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownAZ, ChevronLeft, ChevronRight, Download, GripVertical, Loader2, ShieldCheck, SlidersHorizontal, Square, Trash2, X } from 'lucide-react';
import {
  buildPdf, formatBytes, isAbort, loadImage, moveItem, pageLayout, preparePdfPage,
  type PageOrientation, type PageSize, type PdfOptions, type PdfPage,
} from '@core';
import Dropzone from './Dropzone';
import { useAnnounce } from '../lib/announce';
import { saveBlob } from '../lib/download';
import { numberIn, oneOf, usePersisted } from '../lib/usePersisted';
import { useReorder } from '../lib/useReorder';
import type { Dict } from '../i18n';

interface Item { id: number; file: File; thumb: string; width: number; height: number }
type Quality = 'original' | 'compact';
const MARGINS = [0, 5, 10, 20];
let seq = 0;

export default function PdfTool({ ui }: { ui: Dict['ui'] }) {
  const [items, setItems] = useState<Item[]>([]);
  const [size, setSize] = usePersisted<PageSize>('pdf.size', 'a4', oneOf<PageSize>(['a4', 'letter', 'fit']));
  const [orientation, setOrientation] = usePersisted<PageOrientation>('pdf.orientation', 'auto', oneOf<PageOrientation>(['auto', 'portrait', 'landscape']));
  const [marginMm, setMarginMm] = usePersisted('pdf.margin', 10, numberIn(0, 100));
  const [quality, setQuality] = usePersisted<Quality>('pdf.quality', 'original', oneOf<Quality>(['original', 'compact']));
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<{ bytes: number } | null>(null);
  const [error, setError] = useState('');
  useAnnounce(!!progress, ui.processing, result ? ui.srDone : '');
  const abort = useRef<AbortController | null>(null);
  const opts: PdfOptions = useMemo(() => ({ size, orientation, marginMm }), [size, orientation, marginMm]);

  useEffect(() => () => items.forEach((i) => URL.revokeObjectURL(i.thumb)), []); // eslint-disable-line
  useEffect(() => { setResult(null); setError(''); }, [items, opts, quality]);

  const add = async (files: File[]) => {
    const loaded = await Promise.all(files.map(async (file) => {
      try {
        const img = await loadImage(file); // dimensions after EXIF orientation
        const it = { id: ++seq, file, thumb: URL.createObjectURL(file), width: img.width, height: img.height };
        img.close();
        return it;
      } catch { return null; }
    }));
    setItems((p) => [...p, ...loaded.filter((x): x is Item => !!x)]);
  };
  const remove = (id: number) => setItems((p) => {
    const it = p.find((i) => i.id === id);
    if (it) URL.revokeObjectURL(it.thumb);
    return p.filter((i) => i.id !== id);
  });
  const clear = () => { items.forEach((i) => URL.revokeObjectURL(i.thumb)); setItems([]); };
  const move = (from: number, to: number) => setItems((p) => moveItem(p, from, to));
  const sortByName = () => setItems((p) => [...p].sort((a, b) => a.file.name.localeCompare(b.file.name, undefined, { numeric: true })));
  const { tileProps, tileClass } = useReorder(move);

  const download = async () => {
    setProgress({ done: 0, total: items.length });
    setError('');
    const ac = new AbortController();
    abort.current = ac;
    try {
      const pages: PdfPage[] = [];
      for (const it of items) {
        pages.push(await preparePdfPage(it.file, quality, undefined, ac.signal));
        setProgress((p) => p && { ...p, done: p.done + 1 });
      }
      ac.signal.throwIfAborted();
      const bytes = await buildPdf(pages, opts, ui.pdfName.replace(/\.pdf$/, ''));
      const name = items.length === 1 ? items[0]!.file.name.replace(/\.[^.]+$/, '') + '.pdf' : ui.pdfName;
      saveBlob(new Blob([bytes as BlobPart], { type: 'application/pdf' }), name);
      setResult({ bytes: bytes.length });
    } catch (e) {
      if (isAbort(e)) return;
      console.error(e);
      setError(e instanceof Error ? e.message : String(e));
    } finally { setProgress(null); abort.current = null; }
  };

  if (!items.length) return <Dropzone onFiles={add} ui={ui} />;

  const busy = !!progress;
  const seg = <T extends string | number>(id: string, value: T, set: (v: T) => void, options: [T, string][], disabled = false) => (
    <div className="seg" role="radiogroup" aria-labelledby={id}>
      {options.map(([v, label]) => <button key={String(v)} type="button" role="radio" aria-checked={value === v} disabled={disabled} onClick={() => set(v)}>{label}</button>)}
    </div>
  );

  return (
    <div className="work">
      <div className="col">
        <div className="pdfbar">
          <span className="engine">{ui.pages.replace('{n}', String(items.length))}</span>
          <button type="button" className="btn ghost sm" onClick={sortByName}><ArrowDownAZ size={15} />{ui.sortName}</button>
        </div>
        <ul className="tiles pages" aria-label={ui.dragHint}>
          {items.map((it, i) => {
            const L = pageLayout(it.width, it.height, opts);
            return (
              <li key={it.id} {...tileProps(i)} className={`thumbtile${tileClass(i)}`} title={it.file.name}>
                <div className="tt-page">
                  <div className={`sheet${L.pageW > L.pageH ? ' wide' : ''}`} style={{ aspectRatio: `${L.pageW} / ${L.pageH}` }}>
                    <img src={it.thumb} alt={it.file.name} draggable={false} style={{
                      left: `${(L.x / L.pageW) * 100}%`, top: `${((L.pageH - L.y - L.h) / L.pageH) * 100}%`,
                      width: `${(L.w / L.pageW) * 100}%`, height: `${(L.h / L.pageH) * 100}%`,
                    }} />
                  </div>
                </div>
                <span className="tt-n">{i + 1}</span>
                <GripVertical className="tt-grip" size={14} aria-hidden />
                <div className="tt-act">
                  <button type="button" className="iconbtn" aria-label={`${ui.moveEarlier}: ${it.file.name}`} title={ui.moveEarlier} disabled={i === 0} onClick={() => move(i, i - 1)}><ChevronLeft size={15} /></button>
                  <button type="button" className="iconbtn" aria-label={`${ui.remove}: ${it.file.name}`} title={ui.remove} onClick={() => remove(it.id)}><X size={15} /></button>
                  <button type="button" className="iconbtn" aria-label={`${ui.moveLater}: ${it.file.name}`} title={ui.moveLater} disabled={i === items.length - 1} onClick={() => move(i, i + 1)}><ChevronRight size={15} /></button>
                </div>
              </li>
            );
          })}
          <li className="thumbtile add"><Dropzone onFiles={add} ui={ui} compact /></li>
        </ul>
      </div>

      <aside className="panel" aria-label={ui.settings}>
        <h2><SlidersHorizontal size={17} />{ui.settings}</h2>
        <div className="field">
          <span className="lbl" id="ps">{ui.pageSize}</span>
          {seg<PageSize>('ps', size, setSize, [['a4', 'A4'], ['letter', 'Letter'], ['fit', ui.pageFit]])}
        </div>
        <div className="field">
          <span className="lbl" id="po">{ui.orientation}</span>
          {seg<PageOrientation>('po', orientation, setOrientation, [['auto', ui.oriAuto], ['portrait', ui.oriPortrait], ['landscape', ui.oriLandscape]], size === 'fit')}
        </div>
        <div className="field">
          <span className="lbl" id="pm">{ui.margin}</span>
          {seg<number>('pm', marginMm, setMarginMm, MARGINS.map((m) => [m, m ? `${m} mm` : '0']))}
        </div>
        <div className="field">
          <span className="lbl" id="pq">{ui.pdfQuality}</span>
          {seg<Quality>('pq', quality, setQuality, [['original', ui.pdfOriginal], ['compact', ui.pdfCompact]])}
          <p className="hint">{quality === 'original' ? ui.pdfOriginalHint : ui.pdfCompactHint}</p>
        </div>
        {busy ? (
          <div className="runrow">
            <button className="btn primary wide" disabled><Loader2 className="spin" size={18} />{ui.preparing} {progress!.done}/{progress!.total}</button>
            <button className="btn" onClick={() => abort.current?.abort()}><Square size={14} fill="currentColor" />{ui.cancel}</button>
          </div>
        ) : (
          <button className="btn primary wide" onClick={download}><Download size={17} />{ui.downloadPdf}</button>
        )}
        {busy && <div className="bar-progress" role="progressbar" aria-label={ui.processing} aria-valuemin={0} aria-valuemax={progress!.total} aria-valuenow={progress!.done}><i style={{ width: `${(progress!.done / progress!.total) * 100}%` }} /></div>}
        {result && <p className="engine out">PDF · <b>{formatBytes(result.bytes)}</b></p>}
        {error && <p className="err" role="alert">{error}</p>}
        <button className="btn ghost" onClick={clear}><Trash2 size={16} />{ui.clear}</button>
        <p className="priv"><ShieldCheck size={16} />{ui.privacyNote}</p>
      </aside>
    </div>
  );
}
