import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Download, Film, Loader2, Play, ShieldCheck, SlidersHorizontal, Square } from 'lucide-react';
import {
  captureFrames, clipFrames, fitSize, formatBytes, GifWorker, gifDuration, isAbort, maxClipSeconds, openVideo, replaceExtension,
  VIDEO_FPS, VIDEO_SPEEDS, type AnimationFormat,
} from '@core';
import Dropzone from './Dropzone';
import { useAnnounce } from '../lib/announce';
import { saveBlob } from '../lib/download';
import { numberIn, oneOf, usePersisted } from '../lib/usePersisted';
import type { Dict } from '../i18n';

const SIZES = [240, 320, 480, 640] as const;
const COLORS = [256, 128, 64] as const;
/** A new video starts with this much of it selected. */
const FIRST_CLIP_S = 5;

const fmt = (s: string, vars: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));
const secs = (s: number) => s.toFixed(1);

interface Meta { duration: number; width: number; height: number }
interface Result { url: string; bytes: number; width: number; height: number; frames: number; ms: number }
const FORMATS: AnimationFormat[] = ['gif', 'webp'];
const NAME = { gif: 'GIF', webp: 'WebP' };
type Work = { step: 'read' | 'encode'; done: number; total: number };

export default function VideoGifTool({ ui, initial }: { ui: Dict['ui']; /** Target preselected (format landing pages). */ initial?: AnimationFormat }) {
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState('');
  const [meta, setMeta] = useState<Meta | null>(null);
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(0);
  const [fps, setFps] = usePersisted('videogif.fps', 10, oneOf<number>(VIDEO_FPS));
  const [size, setSize] = usePersisted('videogif.size', 480, oneOf<number>(SIZES));
  const [speed, setSpeed] = usePersisted('videogif.speed', 1, oneOf<number>(VIDEO_SPEEDS));
  const [colors, setColors] = usePersisted('videogif.colors', 256, oneOf<number>(COLORS));
  const [format, setFormat] = usePersisted<AnimationFormat>(initial ? undefined : 'videogif.format', initial ?? 'gif', oneOf(FORMATS));
  const [quality, setQuality] = usePersisted('videogif.quality', 75, numberIn(10, 100));
  const name = NAME[format];
  const [loop, setLoop] = usePersisted('videogif.loop', true, (v) => (typeof v === 'boolean' ? v : undefined));
  const [work, setWork] = useState<Work | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [show, setShow] = useState<'video' | 'gif'>('video');
  const [error, setError] = useState('');
  useAnnounce(!!work, ui.processing, result ? ui.srDone : '');
  const preview = useRef<HTMLVideoElement>(null);
  const grabber = useRef<HTMLVideoElement | null>(null);
  const worker = useRef<GifWorker | null>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => () => { worker.current?.dispose(); abort.current?.abort(); }, []);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  useEffect(() => () => { if (result) URL.revokeObjectURL(result.url); }, [result]);
  // A result made from other settings would be misleading: drop it when anything changes.
  useEffect(() => { setResult(null); setShow('video'); }, [file, start, end, fps, size, speed, colors, loop, format, quality]);

  const open = async (files: File[]) => {
    const f = files[0]!;
    abort.current?.abort();
    setError(''); setMeta(null); setWork(null);
    const u = URL.createObjectURL(f);
    setFile(f); setUrl(u);
    try {
      const v = await openVideo(u);
      grabber.current = v;
      setMeta({ duration: v.duration, width: v.videoWidth, height: v.videoHeight });
      setStart(0); setEnd(Math.min(v.duration, FIRST_CLIP_S));
    } catch (e) {
      console.error(e);
      setError(ui.vgCantPlay);
    }
  };

  /** Biggest size that does anything for this video (the first one at or over its longest side). */
  const cap = meta ? (SIZES.find((x) => x >= Math.max(meta.width, meta.height)) ?? Infinity) : Infinity;
  const out = useMemo(() => (meta ? fitSize(meta.width, meta.height, size) : null), [meta, size]);
  // What the GIF will be: frame count and running time (the delays, as written).
  const plan = useMemo(() => {
    if (!meta) return { n: 0, ms: 0 };
    const { delays } = clipFrames({ start, end, fps, speed });
    return { n: delays.length, ms: delays.reduce((a, b) => a + b, 0) };
  }, [meta, start, end, fps, speed]);
  const frames = plan.n;
  const maxS = out ? maxClipSeconds(out.width, out.height, fps, speed) : Infinity;
  const tooLong = end - start > maxS;

  const seekPreview = (t: number) => { const v = preview.current; if (v) { v.pause(); v.currentTime = t; } };
  const moveStart = (t: number) => { const s = Math.min(t, end - 0.1); setStart(Math.max(0, s)); seekPreview(Math.max(0, s)); };
  const moveEnd = (t: number) => { const e = Math.max(t, start + 0.1); setEnd(Math.min(meta!.duration, e)); seekPreview(Math.min(meta!.duration, e)); };

  const make = async () => {
    const v = grabber.current;
    if (!v || !meta || !out || tooLong) return;
    const ctl = new AbortController();
    abort.current = ctl;
    setError(''); setResult(null);
    try {
      const clip = { start, end, fps, speed };
      setWork({ step: 'read', done: 0, total: frames });
      const fr = await captureFrames(v, clip, out.width, out.height, (done, total) => setWork({ step: 'read', done, total }), ctl.signal);
      const ms = gifDuration(fr);
      setWork({ step: 'encode', done: 0, total: fr.length });
      const encoding = (worker.current ??= new GifWorker()).encode(
        { frames: fr, srcWidth: out.width, srcHeight: out.height, width: out.width, height: out.height, format, colors, quality: quality / 100, plays: loop ? 0 : 1 },
        (done, total) => !ctl.signal.aborted && setWork({ step: 'encode', done, total }),
        true,
      );
      // The worker can't be interrupted mid-encode: cancelling starts a fresh one.
      const cancelled = new Promise<never>((_, reject) => ctl.signal.addEventListener('abort', () => {
        worker.current?.dispose(); worker.current = null; reject(new DOMException('Aborted', 'AbortError'));
      }));
      const { bytes } = await Promise.race([encoding, cancelled]);
      setResult({ url: URL.createObjectURL(new Blob([bytes], { type: `image/${format}` })), bytes: bytes.length, width: out.width, height: out.height, frames: fr.length, ms });
      setShow('gif');
    } catch (e) {
      if (!isAbort(e)) { console.error(e); setError(ui.gfFailed); }
    } finally {
      if (abort.current === ctl) { abort.current = null; setWork(null); }
    }
  };

  const save = () => { if (result && file) void fetch(result.url).then((r) => r.blob()).then((b) => saveBlob(b, replaceExtension(file.name, format))); };

  const errorBox = error && <p className="gf-error" role="alert"><AlertCircle size={16} />{error}</p>;
  if (!meta) return <>{errorBox}<Dropzone onFiles={open} ui={ui} multiple={false} kind="video" /></>;

  const busy = !!work;
  const pct = (t: number) => `${(t / meta.duration) * 100}%`;
  return (
    <div className="work img-first">
      <div className="col">
        {result && (
          <div className="seg vg-view" role="radiogroup" aria-label={ui.vgView}>
            <button type="button" role="radio" aria-checked={show === 'video'} onClick={() => setShow('video')}>{ui.vgVideo}</button>
            <button type="button" role="radio" aria-checked={show === 'gif'} onClick={() => setShow('gif')}>{name}</button>
          </div>
        )}
        <div className="stagewrap checker gf-stage" aria-busy={busy}>
          <video ref={preview} src={url} controls muted playsInline className="vg-video" hidden={show === 'gif'} />
          {show === 'gif' && result && <img src={result.url} alt="" className="gf-img" />}
          {work && (
            <div className="dl">
              <Loader2 className="spin" size={26} />
              <strong>{work.step === 'read' ? ui.vgReading : fmt(ui.gfWorking, { f: name })}</strong>
              <span>{work.done} / {work.total}</span>
            </div>
          )}
        </div>
        {errorBox}
        <div className="vg-trim" style={{ '--a': pct(start), '--b': pct(end) } as React.CSSProperties}>
          <div className="vg-track" aria-hidden="true"><span /></div>
          <div className="field">
            <label htmlFor="vs">{ui.vgStart}<output>{secs(start)} s</output></label>
            <input id="vs" type="range" min={0} max={meta.duration} step={0.1} value={start} disabled={busy} onChange={(e) => moveStart(+e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="ve">{ui.vgEnd}<output>{secs(end)} s</output></label>
            <input id="ve" type="range" min={0} max={meta.duration} step={0.1} value={end} disabled={busy} onChange={(e) => moveEnd(+e.target.value)} />
          </div>
          <p className="hint">{fmt(ui.vgLength, { s: secs(meta.duration), f: name })}</p>
        </div>
        <Dropzone onFiles={open} ui={ui} multiple={false} kind="video" compact label={ui.vgPickVideo} />
      </div>
      <aside className="panel" aria-label={ui.settings}>
        <h2><SlidersHorizontal size={17} />{ui.settings}</h2>
        <div className="field">
          <span className="lbl" id="vo">{ui.format}</span>
          <div className="seg" role="radiogroup" aria-labelledby="vo">
            {FORMATS.map((f) => <button key={f} type="button" role="radio" aria-checked={format === f} disabled={busy} onClick={() => setFormat(f)}>{NAME[f]}</button>)}
          </div>
        </div>
        <div className="field">
          <span className="lbl" id="vf">{ui.vgFps}</span>
          <div className="seg" role="radiogroup" aria-labelledby="vf">
            {VIDEO_FPS.map((f) => <button key={f} type="button" role="radio" aria-checked={fps === f} disabled={busy} onClick={() => setFps(f)}>{f}</button>)}
          </div>
        </div>
        <div className="field">
          <span className="lbl" id="vz">{ui.gfSize}</span>
          <div className="seg" role="radiogroup" aria-labelledby="vz">
            {/* GIFs aren't enlarged: sizes over the video's own are off, and the biggest one left stands for "as is". */}
            {SIZES.map((s) => (
              <button key={s} type="button" role="radio" aria-checked={Math.min(size, cap) === s} disabled={busy || s > cap} onClick={() => setSize(s)}>{s}</button>
            ))}
          </div>
        </div>
        <div className="field">
          <span className="lbl" id="vp">{ui.vgSpeed}</span>
          <div className="seg" role="radiogroup" aria-labelledby="vp">
            {VIDEO_SPEEDS.map((s) => <button key={s} type="button" role="radio" aria-checked={speed === s} disabled={busy} onClick={() => setSpeed(s)}>{s}×</button>)}
          </div>
        </div>
        {format === 'webp' ? (
          <div className="field">
            <label htmlFor="vq">{ui.quality}<output>{quality}</output></label>
            <input id="vq" type="range" min={10} max={100} step={5} value={quality} disabled={busy} onChange={(e) => setQuality(+e.target.value)} />
          </div>
        ) : <div className="field">
          <span className="lbl" id="vc">{ui.gfColors}</span>
          <div className="seg" role="radiogroup" aria-labelledby="vc">
            {COLORS.map((c) => <button key={c} type="button" role="radio" aria-checked={colors === c} disabled={busy} onClick={() => setColors(c)}>{c}</button>)}
          </div>
        </div>}
        <label className="check"><input type="checkbox" checked={loop} disabled={busy} onChange={(e) => setLoop(e.target.checked)} />{ui.gfLoop}</label>
        {out && <p className="engine">{fmt(ui.gfInfo, { w: out.width, h: out.height, n: frames, s: secs(plan.ms / 1000) })}</p>}
        {tooLong && <p className="engine bad"><AlertCircle size={14} />{fmt(ui.vgTooLong, { s: maxS })}</p>}
        {busy
          ? <button className="btn wide" onClick={() => abort.current?.abort()}><Square size={15} />{ui.cancel}</button>
          : <button className={`btn wide${result ? '' : ' primary'}`} disabled={tooLong} onClick={() => void make()}>{result ? <Film size={17} /> : <Play size={17} />}{fmt(ui.vgMake, { f: name })}</button>}
        {result && (
          <>
            <p className="engine out">{fmt(ui.gfInfo, { w: result.width, h: result.height, n: result.frames, s: secs(result.ms / 1000) })} · {formatBytes(result.bytes)}</p>
            <button className="btn primary wide" onClick={save}><Download size={17} />{fmt(ui.gfDownload, { f: name })}</button>
          </>
        )}
        <p className="priv"><ShieldCheck size={16} />{ui.privacyNote}</p>
      </aside>
    </div>
  );
}
