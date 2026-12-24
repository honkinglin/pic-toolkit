import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ChevronLeft, ChevronRight, Download, Loader2, ShieldCheck, SlidersHorizontal, X } from 'lucide-react';
import {
  dropFrames, fitSize, formatBytes, GifWorker, gifDuration, makeZip, prepareSource, replaceExtension, isAnimated,
  type AnimationFormat, type AnimationJob, type DecodedGif, type GifFrame,
} from '@core';
import Dropzone from './Dropzone';
import { useAnnounce } from '../lib/announce';
import { saveBlob } from '../lib/download';
import type { Dict } from '../i18n';

type Mode = 'make' | 'split' | 'compress';
type Bg = 'transparent' | '#ffffff' | '#000000';
const MODES: Mode[] = ['make', 'split', 'compress'];
const SIZES = [320, 480, 640, 800, 1080];
const COLORS = [256, 128, 64, 32];
const SCALES = [100, 75, 50, 33];
const SKIPS = [1, 2, 3];
/** Settings settle for this long before the GIF is re-encoded. */
const DEBOUNCE_MS = 350;

const fmt = (s: string, vars: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));
const secs = (ms: number) => (ms / 1000).toFixed(1);
const isGif = (f: File) => f.type === 'image/gif' || /\.gif$/i.test(f.name);
const OUTS: [AnimationFormat, string][] = [['gif', 'GIF'], ['webp', 'WebP']];

interface Pic { id: number; file: File; url: string }
interface Result { url: string; size: number; width: number; height: number; frames: number; ms: number }

/** A frame drawn into a small canvas (split view). */
function FrameThumb({ f, w, h, onClick, label }: { f: GifFrame; w: number; h: number; onClick: () => void; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    c.width = w; c.height = h;
    c.getContext('2d')!.putImageData(new ImageData(f.rgba, w, h), 0, 0);
  }, [f, w, h]);
  return <button type="button" className="gf-frame checker" onClick={onClick} title={label} aria-label={label}><canvas ref={ref} /><span>{label}</span></button>;
}

export default function GifTool({ ui }: { ui: Dict['ui'] }) {
  const [mode, setMode] = useState<Mode>('make');
  // Make
  const [pics, setPics] = useState<Pic[]>([]);
  const [size, setSize] = useState(480);
  const [delay, setDelay] = useState(500);
  const [bg, setBg] = useState<Bg>('#ffffff');
  // Split / compress
  const [gifFile, setGifFile] = useState<File | null>(null);
  const [gifUrl, setGifUrl] = useState('');
  const [gif, setGif] = useState<DecodedGif | null>(null);
  const [scale, setScale] = useState(75);
  // Compress starts lighter than make: re-encoding at full size and 256 colours rarely saves anything.
  const [cColors, setCColors] = useState(128);
  const [skip, setSkip] = useState(1);
  // Shared
  const [colors, setColors] = useState(256);
  const [loop, setLoop] = useState(true);
  const [out, setOut] = useState<AnimationFormat>('gif');
  const [quality, setQuality] = useState(75);
  const outName = out === 'gif' ? 'GIF' : 'WebP';
  const [result, setResult] = useState<Result | null>(null);
  const [prog, setProg] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState('');
  useAnnounce(!!prog, ui.processing, result ? ui.srDone : '');
  const [busy, setBusy] = useState(false);
  const worker = useRef<GifWorker | null>(null);
  const token = useRef(0);
  const seq = useRef(0);
  const getWorker = () => (worker.current ??= new GifWorker());

  useEffect(() => () => worker.current?.dispose(), []);
  useEffect(() => () => { if (result) URL.revokeObjectURL(result.url); }, [result]);
  useEffect(() => () => { if (gifUrl) URL.revokeObjectURL(gifUrl); }, [gifUrl]);
  useEffect(() => () => pics.forEach((p) => URL.revokeObjectURL(p.url)), []); // eslint-disable-line

  const switchMode = (m: Mode) => { token.current++; setMode(m); setResult(null); setProg(null); setError(''); };

  const addPics = (files: File[]) => setPics((p) => [...p, ...files.map((file) => ({ id: ++seq.current, file, url: URL.createObjectURL(file) }))]);
  const movePic = (i: number, d: -1 | 1) => setPics((p) => { const n = [...p]; [n[i], n[i + d]] = [n[i + d]!, n[i]!]; return n; });
  const removePic = (i: number) => setPics((p) => { URL.revokeObjectURL(p[i]!.url); return p.filter((_, k) => k !== i); });

  const openGif = async (files: File[]) => {
    const f = files[0]!;
    token.current++;
    setResult(null); setError(''); setGif(null);
    if (!isGif(f) && !(await isAnimated(f))) { setGifFile(null); setError(ui.gfNeedGif); return; }
    setGifFile(f); setGifUrl(URL.createObjectURL(f)); setBusy(true);
    try { setGif(await getWorker().decode(await f.arrayBuffer())); }
    catch (e) { console.error(e); setError(ui.gfFailed); }
    finally { setBusy(false); }
  };

  /** Frames for the "make" mode: every picture fitted (contain) into the first one's shape. */
  const makeFrames = async (t: number): Promise<{ frames: GifFrame[]; width: number; height: number } | null> => {
    const bmps = await Promise.all(pics.map(async (p) => createImageBitmap(await prepareSource(p.file))));
    if (t !== token.current) { bmps.forEach((b) => b.close()); return null; }
    const { width, height } = fitSize(bmps[0]!.width, bmps[0]!.height, size);
    const c = new OffscreenCanvas(width, height);
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.imageSmoothingQuality = 'high';
    const frames = bmps.map((b) => {
      g.clearRect(0, 0, width, height);
      if (bg !== 'transparent') { g.fillStyle = bg; g.fillRect(0, 0, width, height); }
      const k = Math.min(width / b.width, height / b.height), w = b.width * k, h = b.height * k;
      g.drawImage(b, (width - w) / 2, (height - h) / 2, w, h);
      b.close();
      return { rgba: g.getImageData(0, 0, width, height).data, delay };
    });
    return { frames, width, height };
  };

  // Re-encode whenever the inputs or settings change (debounced); a newer run cancels an older one.
  const ready = mode === 'make' ? pics.length > 0 : mode === 'compress' && !!gif;
  useEffect(() => {
    if (!ready) { setResult(null); return; }
    const t = ++token.current;
    const timer = setTimeout(async () => {
      setProg({ done: 0, total: 0 }); setError('');
      try {
        let job: AnimationJob;
        const shared = { format: out, quality: quality / 100, plays: loop ? 0 : 1 };
        if (mode === 'make') {
          const m = await makeFrames(t);
          if (!m) return;
          job = { frames: m.frames, srcWidth: m.width, srcHeight: m.height, width: m.width, height: m.height, colors, ...shared };
        } else {
          const g = gif!, box = fitSize(g.width, g.height, Math.round((Math.max(g.width, g.height) * scale) / 100));
          job = { frames: dropFrames(g.frames, skip), srcWidth: g.width, srcHeight: g.height, ...box, colors: cColors, ...shared };
        }
        const { bytes } = await getWorker().encode(job, (done, total) => t === token.current && setProg({ done, total }));
        if (t !== token.current) return;
        setResult({ url: URL.createObjectURL(new Blob([bytes], { type: `image/${out}` })), size: bytes.length, width: job.width, height: job.height, frames: job.frames.length, ms: gifDuration(job.frames) });
      } catch (e) {
        console.error(e);
        if (t === token.current) { setResult(null); setError(ui.gfFailed); }
      } finally {
        if (t === token.current) setProg(null);
      }
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [mode, ready, pics, size, delay, bg, gif, scale, skip, colors, cColors, loop, out, quality]); // eslint-disable-line

  const framePng = async (f: GifFrame, w: number, h: number) => {
    const c = new OffscreenCanvas(w, h);
    c.getContext('2d')!.putImageData(new ImageData(f.rgba, w, h), 0, 0);
    return new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
  };
  const frameName = (i: number) => replaceExtension(gifFile!.name, `${String(i + 1).padStart(3, '0')}.png`);
  const saveFrame = async (i: number) => saveBlob(new Blob([await framePng(gif!.frames[i]!, gif!.width, gif!.height)], { type: 'image/png' }), frameName(i));
  const saveZip = async () => {
    if (!gif || !gifFile) return;
    setBusy(true);
    try {
      const files = [];
      for (let i = 0; i < gif.frames.length; i++) files.push({ name: frameName(i), data: await framePng(gif.frames[i]!, gif.width, gif.height) });
      saveBlob(makeZip(files), replaceExtension(gifFile.name, 'zip').replace(/\.zip$/, '-frames.zip'));
    } finally { setBusy(false); }
  };

  const saveGif = () => {
    if (!result) return;
    const name = mode === 'make' ? `animation.${out}` : replaceExtension(gifFile!.name, out).replace(/\.\w+$/, `-small.${out}`);
    void fetch(result.url).then((r) => r.blob()).then((b) => saveBlob(b, name));
  };

  // Thumbnails stay small: the frame grid can hold hundreds of frames.
  const thumb = useMemo(() => (gif ? fitSize(gif.width, gif.height, 160) : null), [gif]);
  const splitThumbs = useMemo(() => {
    if (!gif || !thumb || mode !== 'split') return [];
    if (thumb.width === gif.width && thumb.height === gif.height) return gif.frames;
    const src = new OffscreenCanvas(gif.width, gif.height), sg = src.getContext('2d')!;
    const dst = new OffscreenCanvas(thumb.width, thumb.height), dg = dst.getContext('2d', { willReadFrequently: true })!;
    return gif.frames.map((f) => {
      sg.putImageData(new ImageData(f.rgba, gif.width, gif.height), 0, 0);
      dg.clearRect(0, 0, thumb.width, thumb.height);
      dg.drawImage(src, 0, 0, thumb.width, thumb.height);
      return { rgba: dg.getImageData(0, 0, thumb.width, thumb.height).data, delay: f.delay };
    });
  }, [gif, thumb, mode]);

  const modeBar = (
    <div className="seg gf-modes" role="radiogroup" aria-label={ui.gfMode}>
      {MODES.map((m) => <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => switchMode(m)}>{ui[`gf_${m}`]}</button>)}
    </div>
  );

  const working = prog && (
    <div className="dl">
      <Loader2 className="spin" size={26} />
      <strong>{fmt(ui.gfWorking, { f: outName })}</strong>
      {prog.total > 0 && <span>{prog.done} / {prog.total}</span>}
    </div>
  );
  const errorBox = error && <p className="gf-error" role="alert"><AlertCircle size={16} />{error}</p>;
  const [nColors, setN] = mode === 'compress' ? [cColors, setCColors] : [colors, setColors];
  const outField = (
    <div className="field">
      <span className="lbl" id="go">{ui.format}</span>
      <div className="seg" role="radiogroup" aria-labelledby="go">
        {OUTS.map(([f, label]) => <button key={f} type="button" role="radio" aria-checked={out === f} onClick={() => setOut(f)}>{label}</button>)}
      </div>
    </div>
  );
  // GIF is limited by its colors, WebP by its quality.
  const colorField = out === 'webp' ? (
    <div className="field">
      <label htmlFor="gq">{ui.quality}<output>{quality}</output></label>
      <input id="gq" type="range" min={10} max={100} step={5} value={quality} onChange={(e) => setQuality(+e.target.value)} />
    </div>
  ) : (
    <div className="field">
      <span className="lbl" id="gc">{ui.gfColors}</span>
      <div className="seg" role="radiogroup" aria-labelledby="gc">
        {COLORS.map((c) => <button key={c} type="button" role="radio" aria-checked={nColors === c} onClick={() => setN(c)}>{c}</button>)}
      </div>
    </div>
  );
  const resultInfo = result && <p className="engine out">{fmt(ui.gfInfo, { w: result.width, h: result.height, n: result.frames, s: secs(result.ms) })} · {formatBytes(result.size)}</p>;
  const downloadBtn = (
    <button className="btn primary wide" disabled={!result || !!prog} onClick={saveGif}><Download size={17} />{fmt(ui.gfDownload, { f: outName })}</button>
  );

  // ---- Make ----
  if (mode === 'make') {
    if (!pics.length) return <>{modeBar}<Dropzone onFiles={addPics} ui={ui} /></>;
    return (
      <>
        {modeBar}
        <div className="work img-first">
          <div className="col">
            <div className="stagewrap checker gf-stage" aria-busy={!!prog}>
              {result ? <img src={result.url} alt="" className="gf-img" /> : <div className="gf-empty" />}
              {working}
            </div>
            {errorBox}
            <ol className="gf-strip" aria-label={ui.gfOrder}>
              {pics.map((p, i) => (
                <li key={p.id}>
                  <img src={p.url} alt={p.file.name} />
                  <span className="gf-n">{i + 1}</span>
                  <div className="gf-act">
                    <button type="button" className="iconbtn" disabled={i === 0} title={ui.gfEarlier} aria-label={ui.gfEarlier} onClick={() => movePic(i, -1)}><ChevronLeft size={16} /></button>
                    <button type="button" className="iconbtn" title={ui.remove} aria-label={ui.remove} onClick={() => removePic(i)}><X size={16} /></button>
                    <button type="button" className="iconbtn" disabled={i === pics.length - 1} title={ui.gfLater} aria-label={ui.gfLater} onClick={() => movePic(i, 1)}><ChevronRight size={16} /></button>
                  </div>
                </li>
              ))}
            </ol>
            <Dropzone onFiles={addPics} ui={ui} compact />
          </div>
          <aside className="panel" aria-label={ui.settings}>
            <h2><SlidersHorizontal size={17} />{ui.settings}</h2>
            {outField}
            <div className="field">
              <label htmlFor="gd">{ui.gfDelay}<output>{secs(delay)} s</output></label>
              <input id="gd" type="range" min={50} max={3000} step={50} value={delay} onChange={(e) => setDelay(+e.target.value)} />
            </div>
            <div className="field">
              <span className="lbl" id="gs">{ui.gfSize}</span>
              <div className="seg" role="radiogroup" aria-labelledby="gs">
                {SIZES.map((s) => <button key={s} type="button" role="radio" aria-checked={size === s} onClick={() => setSize(s)}>{s}</button>)}
              </div>
            </div>
            <div className="field">
              <span className="lbl" id="gb">{ui.gfBg}</span>
              <div className="seg" role="radiogroup" aria-labelledby="gb">
                {(['#ffffff', '#000000', 'transparent'] as Bg[]).map((b) => (
                  <button key={b} type="button" role="radio" aria-checked={bg === b} onClick={() => setBg(b)}>{b === 'transparent' ? ui.transparent : b === '#ffffff' ? ui.white : ui.black}</button>
                ))}
              </div>
            </div>
            {colorField}
            <label className="check"><input type="checkbox" checked={loop} onChange={(e) => setLoop(e.target.checked)} />{ui.gfLoop}</label>
            {resultInfo}
            {downloadBtn}
            <p className="priv"><ShieldCheck size={16} />{ui.privacyNote}</p>
          </aside>
        </div>
      </>
    );
  }

  // ---- Split / compress: need a GIF first ----
  if (!gifFile) return <>{modeBar}{errorBox}<Dropzone onFiles={openGif} ui={ui} multiple={false} raw label={ui.gfPickGif} /></>;
  const info = gif && <p className="engine">{fmt(ui.gfInfo, { w: gif.width, h: gif.height, n: gif.frames.length, s: secs(gifDuration(gif.frames)) })} · {formatBytes(gifFile.size)}</p>;

  if (mode === 'split') {
    return (
      <>
        {modeBar}
        <div className="work img-first">
          <div className="col">
            {busy && !gif && <div className="stagewrap gf-stage"><div className="dl"><Loader2 className="spin" size={26} /></div></div>}
            {errorBox}
            {gif && thumb && (
              <>
                <p className="hint">{ui.gfFrameHint}</p>
                <div className="gf-frames" style={{ '--gf-w': `${thumb.width}px` } as React.CSSProperties}>
                  {splitThumbs.map((f, i) => (
                    <FrameThumb key={i} f={f} w={thumb.width} h={thumb.height} onClick={() => void saveFrame(i)} label={`${i + 1} · ${f.delay} ms`} />
                  ))}
                </div>
              </>
            )}
            <Dropzone onFiles={openGif} ui={ui} multiple={false} raw compact label={ui.gfPickGif} />
          </div>
          <aside className="panel" aria-label={ui.settings}>
            <h2><SlidersHorizontal size={17} />{ui.settings}</h2>
            <img src={gifUrl} alt={gifFile.name} className="gf-orig checker" />
            {info}
            <button className="btn primary wide" disabled={!gif || busy} onClick={() => void saveZip()}>
              {busy ? <Loader2 className="spin" size={17} /> : <Download size={17} />}{fmt(ui.gfZip, { n: gif?.frames.length ?? 0 })}
            </button>
            <p className="priv"><ShieldCheck size={16} />{ui.privacyNote}</p>
          </aside>
        </div>
      </>
    );
  }

  // ---- Compress ----
  const saved = result && gifFile ? Math.round((1 - result.size / gifFile.size) * 100) : 0;
  return (
    <>
      {modeBar}
      <div className="work img-first">
        <div className="col">
          <div className="stagewrap checker gf-stage" aria-busy={!!prog || busy}>
            <img src={result?.url ?? gifUrl} alt="" className="gf-img" />
            {(busy && !gif) ? <div className="dl"><Loader2 className="spin" size={26} /></div> : working}
          </div>
          {errorBox}
          <Dropzone onFiles={openGif} ui={ui} multiple={false} raw compact label={ui.gfPickGif} />
        </div>
        <aside className="panel" aria-label={ui.settings}>
          <h2><SlidersHorizontal size={17} />{ui.settings}</h2>
          {info}
          {outField}
          <div className="field">
            <span className="lbl" id="gz">{ui.gfScale}</span>
            <div className="seg" role="radiogroup" aria-labelledby="gz">
              {SCALES.map((s) => <button key={s} type="button" role="radio" aria-checked={scale === s} onClick={() => setScale(s)}>{s}%</button>)}
            </div>
          </div>
          {colorField}
          <div className="field">
            <span className="lbl" id="gk">{ui.gfSkip}</span>
            <div className="seg" role="radiogroup" aria-labelledby="gk">
              {SKIPS.map((s) => <button key={s} type="button" role="radio" aria-checked={skip === s} onClick={() => setSkip(s)}>{s === 1 ? ui.gfSkipNone : fmt(ui.gfSkipN, { n: s })}</button>)}
            </div>
          </div>
          <label className="check"><input type="checkbox" checked={loop} onChange={(e) => setLoop(e.target.checked)} />{ui.gfLoop}</label>
          {resultInfo}
          {result && (saved > 0
            ? <p className="hint">{fmt(ui.gfSaved, { from: formatBytes(gifFile.size), to: formatBytes(result.size), pct: saved })}</p>
            : <p className="hint">{out === 'webp' ? ui.gfBiggerWebp : ui.gfBigger}</p>)}
          {downloadBtn}
          <p className="priv"><ShieldCheck size={16} />{ui.privacyNote}</p>
        </aside>
      </div>
    </>
  );
}
