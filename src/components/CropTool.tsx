import { useEffect, useMemo, useRef, useState } from 'react';
import { Circle, Download, FlipHorizontal2, FlipVertical2, Loader2, RotateCcw, RotateCw, ShieldCheck, SlidersHorizontal, Undo2 } from 'lucide-react';
import {
  convertFile, cropToCanvas, dragRect, fitAspectRect, fullRect, IDENTITY, loadImage, normalizeRect, nudgeRect, orientToCanvas, orientedSize, replaceExtension, rotate, SOCIAL_SIZES,
  type Handle, type LoadedImage, type Orientation, type OutputFormat, type Rect, type SocialId,
} from '@core';
import Dropzone from './Dropzone';
import { saveBlob } from '../lib/download';
import { useEngine } from '../lib/useEngine';
import type { Dict } from '../i18n';

type Ratio = 'free' | 'orig' | 'circle' | '1:1' | '4:3' | '3:4' | '16:9' | '9:16';
const RATIOS: Ratio[] = ['free', 'orig', 'circle', '1:1', '4:3', '3:4', '16:9', '9:16'];
const FORMATS: [OutputFormat, string][] = [['png', 'PNG'], ['jpeg', 'JPG'], ['webp', 'WebP'], ['avif', 'AVIF']];
const HANDLES: Exclude<Handle, 'move'>[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

const aspectOf = (r: Ratio, W: number, H: number): number | null => {
  if (r === 'free') return null;
  if (r === 'orig') return W / H;
  if (r === 'circle') return 1;
  const [a, b] = r.split(':').map(Number);
  return a! / b!;
};

export default function CropTool({ ui }: { ui: Dict['ui'] }) {
  const [file, setFile] = useState<File | null>(null);
  const [img, setImg] = useState<LoadedImage | null>(null);
  const [orient, setOrient] = useState<Orientation>(IDENTITY);
  const [ratio, setRatio] = useState<Ratio>('free');
  const [social, setSocial] = useState<SocialId | ''>('');
  const [rect, setRect] = useState<Rect | null>(null);
  const [format, setFormat] = useState<OutputFormat>('png');
  const [quality, setQuality] = useState(90);
  const [busy, setBusy] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const drag = useRef<{ handle: Handle; start: Rect; x: number; y: number; scale: number } | null>(null);
  useEngine(format);

  const oriented = useMemo(() => (img ? orientToCanvas(img, orient) : null), [img, orient]);
  const W = oriented?.width ?? 0, H = oriented?.height ?? 0;
  const preset = SOCIAL_SIZES.find((s) => s.id === social);
  const aspect = !oriented ? null : preset ? preset.w / preset.h : aspectOf(ratio, W, H);

  // Mount the oriented canvas and reset the selection whenever orientation changes.
  useEffect(() => {
    if (!oriented || !host.current) return;
    oriented.style.cssText = 'display:block;max-width:100%;max-height:min(62vh,560px);width:auto;height:auto;border-radius:2px;';
    oriented.setAttribute('aria-label', file?.name ?? '');
    host.current.replaceChildren(oriented);
    setRect(aspect ? fitAspectRect(oriented.width, oriented.height, aspect) : fullRect(oriented.width, oriented.height));
  }, [oriented]); // eslint-disable-line

  useEffect(() => () => img?.close(), [img]);

  const pick = async (files: File[]) => {
    const f = files[0]!;
    const loaded = await loadImage(f);
    setFile(f); setImg(loaded); setOrient(IDENTITY); setRatio('free'); setSocial('');
  };

  const chooseRatio = (r: Ratio) => {
    setRatio(r);
    setSocial('');
    if (!oriented) return;
    const a = aspectOf(r, W, H);
    setRect((cur) => (a ? fitAspectRect(W, H, a, cur ?? undefined) : cur ?? fullRect(W, H)));
  };

  const onDown = (handle: Handle) => (e: React.PointerEvent) => {
    if (!rect || !oriented) return;
    e.preventDefault(); e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { handle, start: rect, x: e.clientX, y: e.clientY, scale: oriented.width / oriented.getBoundingClientRect().width };
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    setRect(dragRect(d.start, d.handle, (e.clientX - d.x) * d.scale, (e.clientY - d.y) * d.scale, W, H, aspect));
  };
  const onUp = () => { drag.current = null; };
  const onKey = (e: React.KeyboardEvent) => {
    const next = rect && nudgeRect(rect, e.key, e.shiftKey, W, H, aspect);
    if (!next) return;
    e.preventDefault();
    setRect(next);
  };

  const setSize = (dim: 'w' | 'h', value: number) => {
    if (!rect || !value) return;
    let w = dim === 'w' ? value : rect.w, h = dim === 'h' ? value : rect.h;
    if (aspect) { if (dim === 'w') h = w / aspect; else w = h * aspect; }
    setRect(normalizeRect({ ...rect, w, h }, W, H));
  };

  const chooseSocial = (id: SocialId | '') => {
    setSocial(id);
    const p = SOCIAL_SIZES.find((s) => s.id === id);
    if (!oriented) return;
    if (p) setRect((cur) => fitAspectRect(W, H, p.w / p.h, cur ?? undefined));
    else chooseRatio('free');
  };

  const reset = () => { setOrient(IDENTITY); setRatio('free'); setSocial(''); };

  const exportIt = async () => {
    if (!oriented || !rect || !file) return;
    setBusy(true);
    try {
      let canvas = cropToCanvas(oriented, rect, !preset && ratio === 'circle');
      if (preset) { // platform preset: exact output size
        const sized = document.createElement('canvas');
        sized.width = preset.w; sized.height = preset.h;
        const ctx = sized.getContext('2d')!;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(canvas, 0, 0, preset.w, preset.h);
        canvas = sized;
      }
      const png = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('export'))), 'image/png'));
      const r = await convertFile(new File([png], file.name, { type: 'image/png' }), { format, quality: quality / 100 });
      saveBlob(r.blob, replaceExtension(file.name, `cropped.${r.extension}`));
    } catch (e) { console.error(e); }
    finally { setBusy(false); }
  };

  if (!file || !img) return <Dropzone onFiles={pick} ui={ui} multiple={false} />;

  const pct = (v: number, total: number) => `${(v / total) * 100}%`;
  const lossy = format !== 'png';
  const [ow, oh] = orientedSize(img.width, img.height, orient.rotation);
  const tools: [string, typeof RotateCcw, () => void, boolean?][] = [
    [ui.rotateLeft, RotateCcw, () => setOrient((o) => ({ ...o, rotation: rotate(o.rotation, -90) }))],
    [ui.rotateRight, RotateCw, () => setOrient((o) => ({ ...o, rotation: rotate(o.rotation, 90) }))],
    [ui.flipH, FlipHorizontal2, () => setOrient((o) => ({ ...o, flipH: !o.flipH })), orient.flipH],
    [ui.flipV, FlipVertical2, () => setOrient((o) => ({ ...o, flipV: !o.flipV })), orient.flipV],
  ];

  return (
    <div className="work img-first">
      <div className="col">
        <div className="stagebar">
          {tools.map(([label, Icon, fn, on]) => (
            <button key={label} type="button" className={`iconbtn${on ? ' on' : ''}`} title={label} aria-label={label} aria-pressed={on} onClick={fn}><Icon size={18} /></button>
          ))}
          <span className="sp" />
          <span className="dim">{ow}×{oh}</span>
        </div>
        <div className="stagewrap checker">
          <div className="stage">
            <div ref={host} />
            {rect && (
              <div className="shade">
                <div className={`cropbox${!preset && ratio === 'circle' ? ' round' : ''}`} tabIndex={0} role="application" aria-label={ui.cropKeys} onKeyDown={onKey} onPointerDown={onDown('move')} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
                  style={{ left: pct(rect.x, W), top: pct(rect.y, H), width: pct(rect.w, W), height: pct(rect.h, H) }}>
                  <i className="g1" /><i className="g2" /><i className="g3" /><i className="g4" />
                  {HANDLES.map((h) => (
                    <b key={h} className={`hd hd-${h}`} onPointerDown={onDown(h)} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} />
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
        <Dropzone onFiles={pick} ui={ui} multiple={false} compact label={ui.changeImage} />
      </div>

      <aside className="panel" aria-label={ui.settings}>
        <h2><SlidersHorizontal size={17} />{ui.settings}</h2>
        <div className="field">
          <label htmlFor="sp">{ui.platformSize}</label>
          <select id="sp" value={social} onChange={(e) => chooseSocial(e.target.value as SocialId | '')}>
            <option value="">{ui.platformNone}</option>
            {(['cn', 'intl'] as const).map((g) => (
              <optgroup key={g} label={g === 'cn' ? ui.platformCn : ui.platformIntl}>
                {SOCIAL_SIZES.filter((s) => s.group === g).map((s) => <option key={s.id} value={s.id}>{ui[`social.${s.id}`]} · {s.w}×{s.h}</option>)}
              </optgroup>
            ))}
          </select>
          {preset && <p className="hint">{ui.platformHint.replace('{size}', `${preset.w}×${preset.h}`)}</p>}
        </div>
        <div className="field">
          <span className="lbl" id="rt">{ui.ratio}</span>
          <div className="seg grid3" role="radiogroup" aria-labelledby="rt">
            {RATIOS.map((r) => (
              <button key={r} type="button" role="radio" aria-checked={!preset && ratio === r} onClick={() => chooseRatio(r)}>
                {r === 'circle' ? <><Circle size={14} />{ui.circle}</> : r === 'free' ? ui.free : r === 'orig' ? ui.orig : r}
              </button>
            ))}
          </div>
        </div>
        {rect && (
          <div className="field">
            <span className="lbl">{ui.cropSize}</span>
            <div className="num">
              <label>W<input type="number" min={1} max={W} value={Math.round(rect.w)} onChange={(e) => setSize('w', +e.target.value)} /><span>{ui.px}</span></label>
              <label>H<input type="number" min={1} max={H} value={Math.round(rect.h)} onChange={(e) => setSize('h', +e.target.value)} /><span>{ui.px}</span></label>
            </div>
          </div>
        )}
        <div className="field">
          <span className="lbl" id="of">{ui.format}</span>
          <div className="seg" role="radiogroup" aria-labelledby="of">
            {FORMATS.map(([f, label]) => <button key={f} type="button" role="radio" aria-checked={format === f} onClick={() => setFormat(f)}>{label}</button>)}
          </div>
        </div>
        {lossy && (
          <div className="field">
            <label htmlFor="cq">{ui.quality}<output>{quality}</output></label>
            <input id="cq" type="range" min={1} max={100} value={quality} onChange={(e) => setQuality(+e.target.value)} />
          </div>
        )}
        <button className="btn primary wide" disabled={busy || !rect} onClick={exportIt}>
          {busy ? <><Loader2 className="spin" size={18} />{ui.exporting}</> : <><Download size={17} />{ui.download}</>}
        </button>
        <button className="btn ghost" onClick={reset}><Undo2 size={16} />{ui.reset}</button>
        <p className="priv"><ShieldCheck size={16} />{ui.privacyNote}</p>
      </aside>
    </div>
  );
}
