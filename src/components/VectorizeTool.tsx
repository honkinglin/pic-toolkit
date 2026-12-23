import { useEffect, useRef, useState } from 'react';
import { Check, Copy, Download, Loader2, ShieldCheck, SlidersHorizontal, Trash2 } from 'lucide-react';
import { formatBytes, replaceExtension, traceFile, type TraceFileResult } from '@core';
import CompareView from './CompareView';
import Dropzone from './Dropzone';
import { useAnnounce } from '../lib/announce';
import { saveBlob } from '../lib/download';
import type { Dict } from '../i18n';

export default function VectorizeTool({ ui }: { ui: Dict['ui'] }) {
  const [file, setFile] = useState<File | null>(null);
  const [thumb, setThumb] = useState('');
  const [mode, setMode] = useState<'color' | 'bw'>('color');
  const [colors, setColors] = useState(16);
  const [detail, setDetail] = useState(50);
  const [res, setRes] = useState<TraceFileResult | null>(null);
  const [svgUrl, setSvgUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  useAnnounce(busy, ui.tracing, error ? '' : ui.srDone);
  const [copied, setCopied] = useState(false);
  const run = useRef(0);

  useEffect(() => {
    if (!file) return;
    const t = ++run.current;
    setBusy(true);
    const timer = setTimeout(async () => {
      try {
        const r = await traceFile(file, { mode, colors, detail: detail / 100 });
        if (t !== run.current) return;
        setRes(r);
        setError(false);
        setSvgUrl((old) => { if (old) URL.revokeObjectURL(old); return URL.createObjectURL(r.blob); });
      } catch (e) {
        console.error(e);
        if (t === run.current) setError(true);
      } finally {
        if (t === run.current) setBusy(false);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [file, mode, colors, detail]);

  const reset = () => { setFile(null); setRes(null); if (thumb) URL.revokeObjectURL(thumb); if (svgUrl) URL.revokeObjectURL(svgUrl); setThumb(''); setSvgUrl(''); };
  const pick = (files: File[]) => {
    if (thumb) URL.revokeObjectURL(thumb);
    if (svgUrl) URL.revokeObjectURL(svgUrl);
    // The old result goes too: it must not be compared with the new picture.
    setFile(files[0]!); setThumb(URL.createObjectURL(files[0]!)); setRes(null); setSvgUrl(''); setError(false);
  };

  if (!file) return <Dropzone onFiles={pick} ui={ui} multiple={false} />;

  const name = replaceExtension(file.name, 'svg');
  const modes: ['color' | 'bw', string][] = [['color', ui.traceColor], ['bw', ui.traceBw]];

  const info = error ? <span className="bad">{ui.failed}</span>
    : res ? <>{formatBytes(file.size)} → {formatBytes(res.blob.size)} · {res.paths} {ui.paths}</> : ui.tracing;
  const spinner = busy && <Loader2 className="spin pvspin" size={28} aria-label={ui.tracing} />;

  return (
    <div className="work img-first">
      <div className="col">
        {svgUrl ? (
          <CompareView diff ui={ui} before={{ src: thumb, name: file.name }} after={{ src: svgUrl, name }} labels={[ui.original, ui.svgResult]} info={info} overlay={spinner} />
        ) : (
          <>
            <div className="stagebar"><span className="sp" /><span className="dim">{info}</span></div>
            <div className="stagewrap checker cmp-wrap cmp-wait" aria-busy={busy}>
              <img className="cmp-only" src={thumb} alt={file.name} />
              {spinner}
            </div>
          </>
        )}
        <Dropzone onFiles={pick} ui={ui} multiple={false} compact label={ui.changeImage} />
      </div>

      <aside className="panel" aria-label={ui.settings}>
        <h2><SlidersHorizontal size={17} />{ui.settings}</h2>
        <div className="field">
          <span className="lbl" id="tm">{ui.mode}</span>
          <div className="seg" role="radiogroup" aria-labelledby="tm">
            {modes.map(([id, label]) => <button key={id} type="button" role="radio" aria-checked={mode === id} onClick={() => setMode(id)}>{label}</button>)}
          </div>
        </div>
        {mode === 'color' && (
          <div className="field">
            <label htmlFor="cl">{ui.colors}<output>{colors}</output></label>
            <input id="cl" type="range" min={2} max={32} value={colors} onChange={(e) => setColors(+e.target.value)} />
          </div>
        )}
        <div className="field">
          <label htmlFor="dt">{ui.detail}<output>{detail}</output></label>
          <input id="dt" type="range" min={0} max={100} value={detail} onChange={(e) => setDetail(+e.target.value)} />
          <div className="ends"><span>{ui.smooth}</span><span>{ui.detailed}</span></div>
        </div>
        <button className="btn primary wide" disabled={!res || busy} onClick={() => saveBlob(res!.blob, name)}><Download size={17} />{ui.downloadSvg}</button>
        <button className="btn wide" disabled={!res || busy} onClick={async () => { await navigator.clipboard.writeText(res!.svg); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
          {copied ? <Check size={16} /> : <Copy size={16} />}{copied ? ui.copied : ui.copySvg}
        </button>
        <button className="btn ghost" onClick={reset}><Trash2 size={16} />{ui.clear}</button>
        <p className="priv"><ShieldCheck size={16} />{ui.privacyNote}</p>
      </aside>
    </div>
  );
}
