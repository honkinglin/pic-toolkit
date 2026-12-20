import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Download, Loader2, ShieldCheck, SlidersHorizontal } from 'lucide-react';
import {
  BEAUTIFY_DEFAULTS, BEAUTIFY_GRADIENTS, beautifyLayout, beautifyScale, encodeBitmap, IDENTITY, loadImage, orientToCanvas, renderBeautify,
  replaceExtension, type BeautifyAspect, type BeautifyFrame, type BeautifyOptions, type BeautifyShadow, type LoadedImage,
} from '@core';
import Dropzone from './Dropzone';
import { saveBlob } from '../lib/download';
import { merged, oneOf, usePersisted } from '../lib/usePersisted';
import { useEngine } from '../lib/useEngine';
import type { Dict } from '../i18n';

type Fmt = 'png' | 'jpeg' | 'webp';
const FORMATS: [Fmt, string][] = [['png', 'PNG'], ['jpeg', 'JPG'], ['webp', 'WebP']];
const FRAMES: BeautifyFrame[] = ['none', 'macos', 'browser'];
const SHADOWS: BeautifyShadow[] = ['none', 'soft', 'strong'];
const ASPECTS: BeautifyAspect[] = ['auto', '1:1', '4:3', '16:9', '9:16', '4:5'];
const PREVIEW_MAX = 1200;
const SOLIDS = ['#ffffff', '#f3f4f6', '#111827'];

export default function BeautifyTool({ ui }: { ui: Dict['ui'] }) {
  const [file, setFile] = useState<File | null>(null);
  const [img, setImg] = useState<LoadedImage | null>(null);
  const [o, setO] = usePersisted<BeautifyOptions>('beautify.options', BEAUTIFY_DEFAULTS, merged(BEAUTIFY_DEFAULTS));
  const [format, setFormat] = usePersisted<Fmt>('beautify.format', 'png', oneOf<Fmt>(['png', 'jpeg', 'webp']));
  const [busy, setBusy] = useState<'save' | 'copy' | null>(null);
  const [copied, setCopied] = useState<boolean | 'failed'>(false);
  const preview = useRef<HTMLCanvasElement>(null);
  useEngine(format);

  const src = useMemo(() => (img ? orientToCanvas(img, IDENTITY) : null), [img]);
  const layout = useMemo(() => (src ? beautifyLayout(src.width, src.height, o) : null), [src, o]);
  const set = <K extends keyof BeautifyOptions>(k: K, v: BeautifyOptions[K]) => setO((p) => ({ ...p, [k]: v }));
  // JPEG has no transparency: a transparent background would turn black, so offer it only for PNG/WebP.
  const noBg = o.background.kind === 'none';

  useEffect(() => () => img?.close(), [img]);

  useEffect(() => {
    const c = preview.current;
    if (!c || !src || !layout) return;
    const k = Math.min(1, PREVIEW_MAX / Math.max(layout.width, layout.height));
    c.width = Math.round(layout.width * k); c.height = Math.round(layout.height * k);
    renderBeautify(c.getContext('2d')!, src, layout, o, k);
  }, [src, layout, o]);

  const pick = async (files: File[]) => {
    const f = files[0]!;
    setImg(await loadImage(f));
    setFile(f);
  };

  /** Full-size render, as a PNG/JPEG/WebP blob. */
  const render = async (fmt: Fmt) => {
    const k = beautifyScale(layout!);
    const c = document.createElement('canvas');
    c.width = Math.round(layout!.width * k); c.height = Math.round(layout!.height * k);
    renderBeautify(c.getContext('2d')!, src!, layout!, o, k);
    if (fmt === 'png' && !noBg) return new Promise<Blob>((r, j) => c.toBlob((b) => (b ? r(b) : j(new Error('encode failed'))), 'image/png'));
    return encodeBitmap(await createImageBitmap(c), { format: fmt, quality: 0.92, background: fmt === 'jpeg' ? '#ffffff' : undefined });
  };

  const save = async () => {
    if (!file || !layout) return;
    setBusy('save');
    try { saveBlob(await render(format), replaceExtension(file.name, `beautified.${format === 'jpeg' ? 'jpg' : format}`)); }
    catch (e) { console.error(e); }
    finally { setBusy(null); }
  };

  const copy = async () => {
    if (!layout) return;
    setBusy('copy');
    try {
      // Pass a promise so Safari keeps the user gesture while the image renders.
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': render('png') })]);
      setCopied(true);
    } catch (e) {
      console.error(e);
      setCopied('failed');
    } finally {
      setBusy(null);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  if (!file || !img) return <Dropzone onFiles={pick} ui={ui} multiple={false} />;

  const bgKey = (c: [string, string]) => c.join();
  return (
    <div className="work img-first">
      <div className="col">
        <div className="stagewrap checker bt-wrap">
          <canvas ref={preview} className="bt-canvas" aria-label={file.name} />
        </div>
        {layout && <p className="bt-size">{`${Math.round(layout.width * beautifyScale(layout))} × ${Math.round(layout.height * beautifyScale(layout))} px`}</p>}
        <Dropzone onFiles={pick} ui={ui} multiple={false} compact label={ui.changeImage} />
      </div>

      <aside className="panel" aria-label={ui.settings}>
        <h2><SlidersHorizontal size={17} />{ui.settings}</h2>
        <div className="field">
          <span className="lbl" id="bb">{ui.btBackground}</span>
          <div className="swatches wrap" role="radiogroup" aria-labelledby="bb">
            {BEAUTIFY_GRADIENTS.map((c) => (
              <button key={bgKey(c)} type="button" role="radio" className="sw" title={c.join(' → ')} aria-label={c.join(' → ')}
                aria-checked={o.background.kind === 'gradient' && bgKey(o.background.colors) === bgKey(c)}
                style={{ '--sw': `linear-gradient(135deg, ${c[0]}, ${c[1]})` } as React.CSSProperties}
                onClick={() => set('background', { kind: 'gradient', colors: c })} />
            ))}
            {SOLIDS.map((c) => (
              <button key={c} type="button" role="radio" className="sw" title={c} aria-label={c}
                aria-checked={o.background.kind === 'solid' && o.background.colors[0] === c}
                style={{ '--sw': c } as React.CSSProperties} onClick={() => set('background', { kind: 'solid', colors: [c, c] })} />
            ))}
            <input type="color" className="sw" aria-label={ui.custom} title={ui.custom} role="radio"
              aria-checked={o.background.kind === 'solid' && !SOLIDS.includes(o.background.colors[0])}
              value={o.background.kind === 'solid' ? o.background.colors[0] : '#2563eb'}
              onChange={(e) => set('background', { kind: 'solid', colors: [e.target.value, e.target.value] })} />
            <button type="button" role="radio" className="sw sw-none" title={ui.transparent} aria-label={ui.transparent} aria-checked={noBg}
              onClick={() => { set('background', { kind: 'none', colors: o.background.colors }); if (format === 'jpeg') setFormat('png'); }} />
          </div>
        </div>
        <div className="field">
          <span className="lbl" id="bf">{ui.btFrame}</span>
          <div className="seg" role="radiogroup" aria-labelledby="bf">
            {FRAMES.map((f) => <button key={f} type="button" role="radio" aria-checked={o.frame === f} onClick={() => set('frame', f)}>{ui[`bt_${f}`]}</button>)}
          </div>
        </div>
        {o.frame !== 'none' && (
          <label className="check"><input type="checkbox" checked={o.dark} onChange={(e) => set('dark', e.target.checked)} />{ui.btDark}</label>
        )}
        <div className="field">
          <label htmlFor="bp">{ui.padding}<output>{o.padding}%</output></label>
          <input id="bp" type="range" min={0} max={25} value={o.padding} onChange={(e) => set('padding', +e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="br">{ui.btRadius}<output>{o.radius}</output></label>
          <input id="br" type="range" min={0} max={60} value={o.radius} onChange={(e) => set('radius', +e.target.value)} />
        </div>
        <div className="field">
          <span className="lbl" id="bs">{ui.shadow}</span>
          <div className="seg" role="radiogroup" aria-labelledby="bs">
            {SHADOWS.map((s) => <button key={s} type="button" role="radio" aria-checked={o.shadow === s} onClick={() => set('shadow', s)}>{ui[`btShadow_${s}`]}</button>)}
          </div>
        </div>
        <div className="field">
          <span className="lbl" id="ba">{ui.ratio}</span>
          <div className="seg wrap" role="radiogroup" aria-labelledby="ba">
            {ASPECTS.map((a) => <button key={a} type="button" role="radio" aria-checked={o.aspect === a} onClick={() => set('aspect', a)}>{a === 'auto' ? ui.btAuto : a}</button>)}
          </div>
        </div>
        <div className="field">
          <span className="lbl" id="bo">{ui.format}</span>
          <div className="seg" role="radiogroup" aria-labelledby="bo">
            {FORMATS.map(([f, l]) => <button key={f} type="button" role="radio" aria-checked={format === f} disabled={f === 'jpeg' && noBg} onClick={() => setFormat(f)}>{l}</button>)}
          </div>
        </div>
        <button className="btn primary wide" disabled={!!busy} onClick={() => void save()}>
          {busy === 'save' ? <><Loader2 className="spin" size={18} />{ui.exporting}</> : <><Download size={17} />{ui.download}</>}
        </button>
        {typeof ClipboardItem !== 'undefined' && (
          <button className="btn wide" disabled={!!busy} onClick={() => void copy()}>
            {copied === true ? <Check size={17} /> : busy === 'copy' ? <Loader2 className="spin" size={17} /> : <Copy size={17} />}
            {copied === true ? ui.copied : copied === 'failed' ? ui.btCopyFailed : ui.btCopy}
          </button>
        )}
        <p className="priv"><ShieldCheck size={16} />{ui.privacyNote}</p>
      </aside>
    </div>
  );
}
