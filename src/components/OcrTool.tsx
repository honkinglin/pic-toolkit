import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Check, CloudDownload, Copy, Download, Loader2, RefreshCw, ShieldCheck, SlidersHorizontal, Trash2 } from 'lucide-react';
import { joinParagraph, linesToText, Ocr, OCR_MODEL_MB, prepareSource, replaceExtension, type OcrLine } from '@core';
import Dropzone from './Dropzone';
import { saveBlob } from '../lib/download';
import type { Dict } from '../i18n';

type Phase = 'loading' | 'working' | 'done' | 'error';
type Layout = 'lines' | 'para';
const mb = (n: number) => (n / 1048576).toFixed(n > 10485760 ? 0 : 1);
const fmt = (s: string, vars: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));

export default function OcrTool({ ui }: { ui: Dict['ui'] }) {
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState('');
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [phase, setPhase] = useState<Phase>('loading');
  const [prog, setProg] = useState({ loaded: 0, total: 0 });
  const [step, setStep] = useState({ done: 0, total: 0 });
  const [lines, setLines] = useState<OcrLine[]>([]);
  const [layout, setLayout] = useState<Layout>('lines');
  const [text, setText] = useState('');
  const [boxes, setBoxes] = useState(true);
  const [sel, setSel] = useState<number | null>(null);
  const [copied, setCopied] = useState<'all' | 'line' | null>(null);
  const [secs, setSecs] = useState(0);
  const ocr = useRef<Ocr | null>(null);
  const ready = useRef(false);
  const token = useRef(0);

  useEffect(() => () => ocr.current?.dispose(), []);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  const base = useMemo(() => linesToText(lines), [lines]);
  useEffect(() => { setText(layout === 'para' ? joinParagraph(base) : base); }, [base, layout]);

  const run = async (f: File) => {
    const t = ++token.current;
    setLines([]); setSel(null); setStep({ done: 0, total: 0 });
    try {
      ocr.current ??= new Ocr();
      if (!ready.current) {
        setPhase('loading'); setProg({ loaded: 0, total: 0 });
        await ocr.current.load((loaded, total) => t === token.current && setProg({ loaded, total }));
        ready.current = true;
      }
      if (t !== token.current) return;
      setPhase('working');
      const bmp = await createImageBitmap(await prepareSource(f));
      setSize({ w: bmp.width, h: bmp.height });
      const t0 = performance.now();
      const out = await ocr.current.recognize(bmp, (done, total) => t === token.current && setStep({ done, total }));
      if (t !== token.current) return;
      setSecs((performance.now() - t0) / 1000);
      setLines(out);
      setPhase('done');
    } catch (e) {
      console.error(e);
      if (t !== token.current) return;
      // A failed load leaves the worker in an unknown state: start over next time.
      if (!ready.current) { ocr.current?.dispose(); ocr.current = null; }
      setPhase('error');
    }
  };

  const pick = (files: File[]) => {
    const f = files[0]!;
    setFile(f); setUrl(URL.createObjectURL(f));
    void run(f);
  };

  const reset = () => {
    token.current++;
    setFile(null); setUrl(''); setLines([]); setText(''); setSel(null);
  };

  const flash = (what: 'all' | 'line') => { setCopied(what); setTimeout(() => setCopied((c) => (c === what ? null : c)), 1500); };
  const copy = async (s: string, what: 'all' | 'line') => {
    try { await navigator.clipboard.writeText(s); flash(what); return; } catch { /* permission denied or no async clipboard: fall back */ }
    const ta = document.createElement('textarea');
    ta.value = s; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
    document.body.append(ta); ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    if (ok) flash(what);
  };

  const pickLine = (i: number) => { setSel(i); void copy(lines[i]!.text, 'line'); };

  if (!file) return <Dropzone onFiles={pick} ui={ui} multiple={false} />;

  const pct = prog.total ? Math.min(100, (prog.loaded / prog.total) * 100) : 0;
  const busy = phase === 'loading' || phase === 'working';

  return (
    <div className="work img-first">
      <div className="col">
        <div className="ocr-pair">
          <div className="stagewrap ocr-stage" aria-busy={busy}>
            <div className="ocr-img">
              <img src={url} alt="" />
              {boxes && size.w > 0 && lines.length > 0 && (
                <svg viewBox={`0 0 ${size.w} ${size.h}`} preserveAspectRatio="none" aria-hidden="true">
                  {lines.map((l, i) => (
                    <polygon key={i} points={l.quad.map((p) => `${p.x},${p.y}`).join(' ')} className={i === sel ? 'sel' : undefined} onClick={() => pickLine(i)}>
                      <title>{l.text}</title>
                    </polygon>
                  ))}
                </svg>
              )}
            </div>
            {phase === 'loading' && (
              <div className="dl">
                <CloudDownload size={26} />
                <strong>{ui.downloadingModel}</strong>
                <div className="bar-progress big"><i style={{ width: `${pct}%` }} /></div>
                <span>{prog.total ? `${mb(prog.loaded)} / ${mb(prog.total)} ${ui.mb}` : '…'}</span>
                <small>{ui.modelOnce}</small>
              </div>
            )}
            {phase === 'working' && (
              <div className="dl">
                <Loader2 className="spin" size={28} />
                <strong>{ui.ocrWorking}</strong>
                {step.total > 0 && <span>{fmt(ui.ocrProgress, { done: step.done, total: step.total })}</span>}
              </div>
            )}
            {phase === 'error' && (
              <div className="dl">
                <AlertCircle size={26} color="var(--bad)" /><strong>{ready.current ? ui.ocrFailed : ui.modelFailed}</strong>
                <button className="btn" onClick={() => run(file)}><RefreshCw size={16} />{ui.retry}</button>
              </div>
            )}
          </div>
          <div className="ocr-out">
            <textarea value={text} onChange={(e) => setText(e.target.value)} aria-label={ui.ocrText} spellCheck={false}
              placeholder={phase === 'done' ? ui.ocrNone : ''} readOnly={phase !== 'done'} />
          </div>
        </div>
        {phase === 'done' && lines.length > 0 && <p className="hint">{copied === 'line' ? ui.ocrLineCopied : ui.ocrHint}</p>}
        <Dropzone onFiles={pick} ui={ui} multiple={false} compact label={ui.changeImage} />
      </div>

      <aside className="panel" aria-label={ui.settings}>
        <h2><SlidersHorizontal size={17} />{ui.settings}</h2>
        <div className="field">
          <span className="lbl" id="ol">{ui.ocrLayout}</span>
          <div className="seg" role="radiogroup" aria-labelledby="ol">
            <button type="button" role="radio" aria-checked={layout === 'lines'} onClick={() => setLayout('lines')}>{ui.ocrKeepLines}</button>
            <button type="button" role="radio" aria-checked={layout === 'para'} onClick={() => setLayout('para')}>{ui.ocrJoin}</button>
          </div>
        </div>
        <label className="check"><input type="checkbox" checked={boxes} onChange={(e) => setBoxes(e.target.checked)} />{ui.ocrBoxes}</label>
        {phase === 'done' && <p className="engine out">{fmt(ui.ocrStats, { n: lines.length, s: secs.toFixed(1) })}</p>}
        <button className="btn primary wide" disabled={phase !== 'done' || !text} onClick={() => copy(text, 'all')}>
          {copied === 'all' ? <Check size={17} /> : <Copy size={17} />}{copied === 'all' ? ui.ocrCopied : ui.ocrCopy}
        </button>
        <button className="btn" disabled={phase !== 'done' || !text} onClick={() => saveBlob(new Blob([text], { type: 'text/plain;charset=utf-8' }), replaceExtension(file.name, 'txt'))}>
          <Download size={16} />{ui.ocrTxt}
        </button>
        <button className="btn ghost" onClick={reset}><Trash2 size={16} />{ui.clear}</button>
        <p className="engine">PP-OCRv4 · {OCR_MODEL_MB} {ui.mb} · {ui.ocrLangs}</p>
        <p className="priv"><ShieldCheck size={16} />{ui.privacyNote}</p>
      </aside>
    </div>
  );
}
