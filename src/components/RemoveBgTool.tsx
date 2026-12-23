import { useEffect, useRef, useState } from 'react';
import { AlertCircle, Download, Loader2, RefreshCw, ShieldCheck, SlidersHorizontal, Trash2, CloudDownload } from 'lucide-react';
import { convertFile, hasWebGpu, MATTING_MODELS, Matter, replaceExtension, type MattingModelId, type OutputFormat } from '@core';
import CompareView from './CompareView';
import Dropzone from './Dropzone';
import { useAnnounce } from '../lib/announce';
import { saveBlob } from '../lib/download';
import type { Dict } from '../i18n';

type Phase = 'idle' | 'loading' | 'working' | 'done' | 'error';
const FORMATS: [OutputFormat, string][] = [['png', 'PNG'], ['webp', 'WebP'], ['jpeg', 'JPG']];
const mb = (n: number) => (n / 1048576).toFixed(n > 10485760 ? 0 : 1);

export default function RemoveBgTool({ ui }: { ui: Dict['ui'] }) {
  const [file, setFile] = useState<File | null>(null);
  const [thumb, setThumb] = useState('');
  const [model, setModel] = useState<MattingModelId>('portrait');
  const [phase, setPhase] = useState<Phase>('idle');
  useAnnounce(phase === 'loading' || phase === 'working', ui.processing, phase === 'done' ? ui.srDone : '');
  const [prog, setProg] = useState({ loaded: 0, total: 0 });
  const [cut, setCut] = useState<Blob | null>(null);
  const [cutUrl, setCutUrl] = useState('');
  const [bg, setBg] = useState('');
  const [format, setFormat] = useState<OutputFormat>('png');
  const [gpu, setGpu] = useState(false);
  const [generalFailed, setGeneralFailed] = useState(false);
  const [busyDl, setBusyDl] = useState(false);
  const matter = useRef<Matter | null>(null);
  const loadedModel = useRef<MattingModelId | null>(null);
  const token = useRef(0);

  useEffect(() => { setGpu(hasWebGpu()); return () => matter.current?.dispose(); }, []);

  const process = async (f: File, m: MattingModelId) => {
    const t = ++token.current;
    matter.current ??= new Matter();
    const mt = matter.current;
    setCut(null);
    try {
      if (loadedModel.current !== m) {
        setPhase('loading'); setProg({ loaded: 0, total: 0 });
        await mt.load(m, (loaded, total) => t === token.current && setProg({ loaded, total }));
        loadedModel.current = m;
      }
      if (t !== token.current) return;
      setPhase('working');
      const { prepareSource } = await import('@core');
      const out = await mt.remove(await prepareSource(f));
      if (t !== token.current) return;
      setCut(out);
      setCutUrl((old) => { if (old) URL.revokeObjectURL(old); return URL.createObjectURL(out); });
      setPhase('done');
    } catch (e) {
      console.error(e);
      if (t !== token.current) return;
      if (m === 'general') {
        // WebGPU can fail at first inference on GPUs with low shader limits: fall back instead of dead-ending.
        // A failed WebGPU session can poison the worker's GPU state: start over with a fresh one.
        matter.current?.dispose();
        matter.current = null;
        loadedModel.current = null;
        setGeneralFailed(true);
        setModel('portrait');
        void process(f, 'portrait');
      } else setPhase('error');
    }
  };

  const pick = (files: File[]) => {
    const f = files[0]!;
    if (thumb) URL.revokeObjectURL(thumb);
    if (cutUrl) { URL.revokeObjectURL(cutUrl); setCutUrl(''); } // the last picture's result
    setFile(f); setThumb(URL.createObjectURL(f));
    void process(f, model);
  };

  const chooseModel = (m: MattingModelId) => {
    if (m === model) return;
    setModel(m);
    if (file) void process(file, m);
  };

  const reset = () => {
    token.current++;
    if (thumb) URL.revokeObjectURL(thumb);
    if (cutUrl) URL.revokeObjectURL(cutUrl);
    setFile(null); setThumb(''); setCut(null); setCutUrl(''); setPhase('idle');
  };

  const download = async () => {
    if (!cut || !file) return;
    setBusyDl(true);
    try {
      let blob = cut;
      let ext = 'png';
      const needsBg = bg || format === 'jpeg';
      if (format !== 'png' || needsBg) {
        const bmp = await createImageBitmap(cut);
        const c = document.createElement('canvas');
        c.width = bmp.width; c.height = bmp.height;
        const ctx = c.getContext('2d')!;
        if (needsBg) { ctx.fillStyle = bg || '#ffffff'; ctx.fillRect(0, 0, c.width, c.height); }
        ctx.drawImage(bmp, 0, 0);
        bmp.close();
        const png = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('export'))), 'image/png'));
        if (format === 'png') blob = png;
        else { const r = await convertFile(new File([png], file.name, { type: 'image/png' }), { format, quality: 0.92 }); blob = r.blob; ext = r.extension; }
      }
      saveBlob(blob, replaceExtension(file.name, `nobg.${ext}`));
    } catch (e) { console.error(e); }
    finally { setBusyDl(false); }
  };

  if (!file) return <Dropzone onFiles={pick} ui={ui} multiple={false} />;

  const busy = phase === 'loading' || phase === 'working';
  const pct = prog.total ? Math.min(100, (prog.loaded / prog.total) * 100) : 0;
  const swatches: [string, string, string?][] = [['', ui.transparent], ['#ffffff', ui.white, '#ffffff'], ['#000000', ui.black, '#000000']];
  const custom = bg && !['#ffffff', '#000000'].includes(bg);
  const models: MattingModelId[] = ['portrait', 'general'];
  const overlay = (
    <>
      {phase === 'loading' && (
        <div className="dl">
          <CloudDownload size={26} />
          <strong>{ui.downloadingModel}</strong>
          <div className="bar-progress big"><i style={{ width: `${pct}%` }} /></div>
          <span>{prog.total ? `${mb(prog.loaded)} / ${mb(prog.total)} ${ui.mb}` : '…'}</span>
          <small>{ui.modelOnce}</small>
        </div>
      )}
      {phase === 'working' && <div className="dl"><Loader2 className="spin" size={28} /><strong>{ui.removing}</strong></div>}
      {phase === 'error' && (
        <div className="dl" role="alert">
          <AlertCircle size={26} color="var(--bad)" /><strong>{cut ? ui.cutoutFailed : ui.modelFailed}</strong>
          <button className="btn" onClick={() => process(file, model)}><RefreshCw size={16} />{ui.retry}</button>
        </div>
      )}
    </>
  );

  return (
    <div className="work">
      <div className="col">
        {cutUrl ? (
          <CompareView ui={ui} before={{ src: thumb, name: file.name }} after={{ src: cutUrl, name: file.name }} labels={[ui.cmpOriginal, ui.cmpCutout]} start={25} background={bg || undefined} overlay={overlay} />
        ) : (
          <div className="stagewrap checker cmp-wrap cmp-wait" aria-busy={busy}>
            <img className="cmp-only" src={thumb} alt={file.name} />
            {overlay}
          </div>
        )}
        <Dropzone onFiles={pick} ui={ui} multiple={false} compact label={ui.changeImage} />
      </div>

      <aside className="panel" aria-label={ui.settings}>
        <h2><SlidersHorizontal size={17} />{ui.settings}</h2>
        <div className="field">
          <span className="lbl" id="mm">{ui.model}</span>
          <div className="seg" role="radiogroup" aria-labelledby="mm">
            {models.map((m) => {
              const info = MATTING_MODELS[m];
              const off = info.webgpu && (!gpu || generalFailed);
              return (
                <button key={m} type="button" role="radio" aria-checked={model === m} disabled={off || busy} title={off ? (generalFailed ? ui.generalUnsupported : ui.needsWebgpu) : undefined} onClick={() => chooseModel(m)}>
                  {m === 'portrait' ? ui.modelPortrait : ui.modelGeneral}<small className="sz">{info.sizeMB} {ui.mb}</small>
                </button>
              );
            })}
          </div>
          {generalFailed && <p className="engine bad"><AlertCircle size={14} />{ui.generalUnsupported}</p>}
          {!gpu && <p className="engine">{MATTING_MODELS.general.sizeMB} {ui.mb} · {ui.needsWebgpu}</p>}
        </div>
        <div className="field">
          <span className="lbl">{ui.outputBg}</span>
          <div className="swatches" role="radiogroup" aria-label={ui.outputBg}>
            {swatches.map(([val, label, color]) => (
              <button key={label} type="button" role="radio" aria-checked={bg === val} aria-label={label} title={label}
                className={`sw${val ? '' : ' checker'}`} style={color ? ({ '--sw': color } as React.CSSProperties) : undefined} onClick={() => setBg(val)} />
            ))}
            <input type="color" className="sw" aria-label={ui.custom} title={ui.custom} data-on={!!custom} value={custom ? bg : '#3b5bff'} onChange={(e) => setBg(e.target.value)} />
          </div>
        </div>
        <div className="field">
          <span className="lbl" id="bf">{ui.format}</span>
          <div className="seg" role="radiogroup" aria-labelledby="bf">
            {FORMATS.map(([f, label]) => <button key={f} type="button" role="radio" aria-checked={format === f} onClick={() => setFormat(f)}>{label}</button>)}
          </div>
        </div>
        <button className="btn primary wide" disabled={!cut || phase !== 'done' || busyDl} onClick={download}>
          {busyDl ? <Loader2 className="spin" size={18} /> : <Download size={17} />}{ui.download}
        </button>
        <button className="btn ghost" onClick={reset}><Trash2 size={16} />{ui.clear}</button>
        <p className="priv"><ShieldCheck size={16} />{ui.privacyNote}</p>
      </aside>
    </div>
  );
}
