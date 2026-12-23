import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Download, Pipette, ShieldCheck, SlidersHorizontal, Trash2 } from 'lucide-react';
import {
  extractPalette, formatColor, IDENTITY, loadImage, orientToCanvas, paletteCss, replaceExtension, rgbToHex, textOn,
  type ColorFormat, type LoadedImage, type RGB,
} from '@core';
import Dropzone from './Dropzone';
import { announce } from '../lib/announce';
import { copyText } from '../lib/copy';
import { saveBlob } from '../lib/download';
import type { Dict } from '../i18n';

const FORMATS: [ColorFormat, string][] = [['hex', 'HEX'], ['rgb', 'RGB'], ['hsl', 'HSL']];
const COUNTS = [5, 8, 10];
/** Palette input: the image scaled to this longest side (plenty for dominant colours, and fast). */
const SAMPLE_MAX = 200;
const PREVIEW_MAX = 1400;
/** Loupe: a square of LOUPE_PX image pixels, each drawn LOUPE_ZOOM times bigger. */
const LOUPE_PX = 11, LOUPE_ZOOM = 10;
const MAX_PICKS = 16;

type EyeDropperCtor = new () => { open(): Promise<{ sRGBHex: string }> };
const eyeDropper = (): EyeDropperCtor | undefined => (typeof window !== 'undefined' ? (window as unknown as { EyeDropper?: EyeDropperCtor }).EyeDropper : undefined);
const hexToRgb = (h: string): RGB => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;

export default function ColorTool({ ui }: { ui: Dict['ui'] }) {
  const [file, setFile] = useState<File | null>(null);
  const [img, setImg] = useState<LoadedImage | null>(null);
  const [format, setFormat] = useState<ColorFormat>('hex');
  const [count, setCount] = useState(8);
  const [picks, setPicks] = useState<RGB[]>([]);
  const [hover, setHover] = useState<{ rgb: RGB; x: number; y: number; left: number; top: number } | null>(null);
  const [copied, setCopied] = useState('');
  const [hasDropper, setHasDropper] = useState(false);
  const view = useRef<HTMLCanvasElement>(null);
  const loupe = useRef<HTMLCanvasElement>(null);

  const src = useMemo(() => (img ? orientToCanvas(img, IDENTITY) : null), [img]);
  const srcCtx = useMemo(() => src?.getContext('2d', { willReadFrequently: true }) ?? null, [src]);
  const palette = useMemo(() => {
    if (!src) return [];
    const k = Math.min(1, SAMPLE_MAX / Math.max(src.width, src.height));
    const c = new OffscreenCanvas(Math.max(1, Math.round(src.width * k)), Math.max(1, Math.round(src.height * k)));
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(src, 0, 0, c.width, c.height);
    return extractPalette(g.getImageData(0, 0, c.width, c.height).data, count);
  }, [src, count]);

  useEffect(() => setHasDropper(!!eyeDropper()), []);
  useEffect(() => () => img?.close(), [img]);
  useEffect(() => {
    const c = view.current;
    if (!c || !src) return;
    const k = Math.min(1, PREVIEW_MAX / Math.max(src.width, src.height));
    c.width = Math.round(src.width * k); c.height = Math.round(src.height * k);
    const g = c.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(src, 0, 0, c.width, c.height);
  }, [src]);

  const pick = async (files: File[]) => {
    const f = files[0]!;
    setImg(await loadImage(f));
    setFile(f); setHover(null);
  };

  const flash = (key: string) => { setCopied(key); setTimeout(() => setCopied((c) => (c === key ? '' : c)), 1400); };
  const copy = async (text: string, key: string) => { if (await copyText(text)) flash(key); };
  const addPick = (rgb: RGB) => setPicks((p) => [rgb, ...p.filter((q) => rgbToHex(q) !== rgbToHex(rgb))].slice(0, MAX_PICKS));

  /** Image pixel under the pointer (full resolution), and draw the loupe around it. */
  const sampleAt = (el: HTMLCanvasElement, clientX: number, clientY: number) => {
    if (!src || !srcCtx) return null;
    const b = el.getBoundingClientRect();
    const x = Math.min(src.width - 1, Math.max(0, Math.floor(((clientX - b.left) / b.width) * src.width)));
    const y = Math.min(src.height - 1, Math.max(0, Math.floor(((clientY - b.top) / b.height) * src.height)));
    const d = srcCtx.getImageData(x, y, 1, 1).data;
    const l = loupe.current;
    if (l) {
      const g = l.getContext('2d')!, half = LOUPE_PX >> 1;
      g.imageSmoothingEnabled = false;
      g.clearRect(0, 0, l.width, l.height);
      g.drawImage(src, x - half, y - half, LOUPE_PX, LOUPE_PX, 0, 0, l.width, l.height);
      g.strokeStyle = textOn([d[0]!, d[1]!, d[2]!]); g.lineWidth = 2;
      g.strokeRect(half * LOUPE_ZOOM, half * LOUPE_ZOOM, LOUPE_ZOOM, LOUPE_ZOOM);
    }
    return { rgb: [d[0]!, d[1]!, d[2]!] as RGB, x, y, left: clientX - b.left, top: clientY - b.top };
  };
  const sample = (e: React.PointerEvent<HTMLCanvasElement>) => sampleAt(e.currentTarget, e.clientX, e.clientY);

  /** Arrow keys move the magnifier (Shift: further), Enter or Space keeps the color. */
  const onKey = (e: React.KeyboardEvent<HTMLCanvasElement>) => {
    const el = e.currentTarget, b = el.getBoundingClientRect();
    const at = hover ?? { left: b.width / 2, top: b.height / 2 };
    const step = e.shiftKey ? 20 : 2;
    const dir = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    const keep = e.key === 'Enter' || e.key === ' ';
    if (!dir && !keep) return;
    e.preventDefault();
    const x = Math.min(b.width - 1, Math.max(0, at.left + (dir?.[0] ?? 0))), y = Math.min(b.height - 1, Math.max(0, at.top + (dir?.[1] ?? 0)));
    const s = sampleAt(el, b.left + x, b.top + y);
    if (!s) return;
    setHover(s);
    if (keep) addPick(s.rgb);
    announce(formatColor(s.rgb, format));
  };

  const useDropper = async () => {
    const Ctor = eyeDropper();
    if (!Ctor) return;
    try { addPick(hexToRgb((await new Ctor().open()).sRGBHex)); } catch { /* cancelled */ }
  };

  const savePalettePng = async () => {
    if (!palette.length || !file) return;
    const sw = 160, c = new OffscreenCanvas(sw * palette.length, 220), g = c.getContext('2d')!;
    palette.forEach((s, i) => {
      g.fillStyle = rgbToHex(s.rgb); g.fillRect(i * sw, 0, sw, 220);
      g.fillStyle = textOn(s.rgb); g.font = '600 20px system-ui, sans-serif'; g.textAlign = 'center';
      g.fillText(rgbToHex(s.rgb), i * sw + sw / 2, 200);
    });
    saveBlob(await c.convertToBlob({ type: 'image/png' }), replaceExtension(file.name, 'png').replace(/\.png$/, '-palette.png'));
  };

  if (!file || !img) return <Dropzone onFiles={pick} ui={ui} multiple={false} />;

  const chip = (rgb: RGB, key: string, extra?: string) => {
    const text = formatColor(rgb, format);
    return (
      <button key={key} type="button" className="cl-chip" onClick={() => void copy(text, key)} title={ui.clCopyHint} style={{ '--c': rgbToHex(rgb), '--t': textOn(rgb) } as React.CSSProperties}>
        <i aria-hidden="true" />
        <span>{copied === key ? ui.copied : text}</span>
        {extra && <small>{extra}</small>}
      </button>
    );
  };

  return (
    <div className="work img-first">
      <div className="col">
        <div className="stagewrap checker cl-wrap">
          <div className="cl-stage">
            <canvas ref={view} className="cl-canvas" tabIndex={0} role="application" aria-label={ui.clKeys} onKeyDown={onKey} onBlur={() => setHover(null)}
              onPointerMove={(e) => setHover(sample(e))} onPointerLeave={() => setHover(null)}
              onPointerDown={(e) => { const s = sample(e); if (s) { setHover(s); addPick(s.rgb); } }} />
            {hover && (
              <div className="cl-loupe" style={{ left: hover.left, top: hover.top }} aria-hidden="true">
                <canvas ref={loupe} width={LOUPE_PX * LOUPE_ZOOM} height={LOUPE_PX * LOUPE_ZOOM} />
                <span style={{ background: rgbToHex(hover.rgb), color: textOn(hover.rgb) }}>{formatColor(hover.rgb, format)}</span>
              </div>
            )}
          </div>
        </div>
        <p className="hint">{ui.clHint}</p>
        <Dropzone onFiles={pick} ui={ui} multiple={false} compact label={ui.changeImage} />
      </div>

      <aside className="panel" aria-label={ui.settings}>
        <h2><SlidersHorizontal size={17} />{ui.settings}</h2>
        <div className="field">
          <span className="lbl" id="cf">{ui.format}</span>
          <div className="seg" role="radiogroup" aria-labelledby="cf">
            {FORMATS.map(([f, l]) => <button key={f} type="button" role="radio" aria-checked={format === f} onClick={() => setFormat(f)}>{l}</button>)}
          </div>
        </div>

        <div className="field">
          <span className="lbl">{ui.clPicked}</span>
          {picks.length ? <div className="cl-list">{picks.map((c, i) => chip(c, `p${i}`))}</div> : <p className="hint">{ui.clNoPicks}</p>}
          <div className="cl-row">
            {hasDropper && <button type="button" className="btn" onClick={() => void useDropper()}><Pipette size={16} />{ui.clDropper}</button>}
            {picks.length > 0 && <button type="button" className="btn ghost" onClick={() => setPicks([])}><Trash2 size={16} />{ui.clear}</button>}
          </div>
        </div>

        <div className="field">
          <span className="lbl" id="cc">{ui.clPalette}</span>
          <div className="seg" role="radiogroup" aria-labelledby="cc">
            {COUNTS.map((n) => <button key={n} type="button" role="radio" aria-checked={count === n} onClick={() => setCount(n)}>{n}</button>)}
          </div>
          <div className="cl-bar" aria-hidden="true">{palette.map((s, i) => <i key={i} style={{ flexGrow: s.share, background: rgbToHex(s.rgb) }} />)}</div>
          <div className="cl-list">{palette.map((s, i) => chip(s.rgb, `s${i}`, `${Math.round(s.share * 100)}%`))}</div>
        </div>
        <button className="btn wide" disabled={!palette.length} onClick={() => void copy(palette.map((s) => formatColor(s.rgb, format)).join('\n'), 'all')}>
          {copied === 'all' ? <Check size={16} /> : <Copy size={16} />}{copied === 'all' ? ui.copied : ui.clCopyAll}
        </button>
        <button className="btn wide" disabled={!palette.length} onClick={() => void copy(paletteCss(palette), 'css')}>
          {copied === 'css' ? <Check size={16} /> : <Copy size={16} />}{copied === 'css' ? ui.copied : ui.clCopyCss}
        </button>
        <button className="btn primary wide" disabled={!palette.length} onClick={() => void savePalettePng()}><Download size={17} />{ui.clSavePng}</button>
        <p className="priv"><ShieldCheck size={16} />{ui.privacyNote}</p>
      </aside>
    </div>
  );
}
