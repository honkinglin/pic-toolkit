import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { AlertCircle, ChevronsLeftRight, Loader2 } from 'lucide-react';
import { compareBox, type PicSize } from '@core';
import DiffLayer, { type DiffResult } from './DiffLayer';
import type { Dict } from '../i18n';

const ZOOMS = [0, 1, 2, 4] as const; // 0: fit to the window
/** Two decimals for small shares, and never "0%" when something was marked. */
const percent = (v: number) => (v < 0.0001 ? '<0.01' : String(+(v * 100).toFixed(v < 0.1 ? 2 : 1)));
const clamp = (v: number) => Math.min(100, Math.max(0, v));

/** A picture: an image URL, or a canvas (shown as it is: no copy, no encoding). */
export type PicSource = string | HTMLCanvasElement;
export interface Side { src: PicSource; name: string }

/** Width that fits a picture into the column and the window, never enlarged. */
export const fitWidth = (w: number, h: number) => `min(100%, ${w}px, ${(62 * w) / h}vh)`;

/** Shows either kind of source. */
export function Picture({ src, alt, className, style }: { src: PicSource; alt: string; className?: string; style?: CSSProperties }) {
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { if (typeof src !== 'string') host.current?.replaceChildren(src); }, [src]);
  return typeof src === 'string'
    ? <img className={className} style={style} src={src} alt={alt} draggable={false} />
    : <div ref={host} className={className} style={style} role="img" aria-label={alt} />;
}

async function measure(src: PicSource): Promise<PicSize> {
  if (typeof src !== 'string') return { width: src.width, height: src.height };
  const img = new Image();
  img.src = src;
  await img.decode();
  return { width: img.naturalWidth, height: img.naturalHeight };
}

/**
 * Two pictures on top of each other with a divider to drag. The divider belongs to the visible area, not
 * to the picture, so it stays in reach when zoomed in: there, dragging the picture moves it around and the
 * divider has its own handle.
 */
export default function CompareView({ before, after, ui, labels = [ui.cmpBefore, ui.cmpAfter], start = 50, background, info, overlay, diff = false }: {
  before: Side; after: Side; ui: Dict['ui'];
  labels?: [string, string];
  /** Where the divider starts, in % from the left. */
  start?: number;
  /** Color behind the second picture, where it is transparent. */
  background?: string;
  /** Shown above the picture instead of the sizes. */
  info?: ReactNode;
  /** Laid over the picture, e.g. progress while a new result is made. */
  overlay?: ReactNode;
  /** Offer the view that marks the differences. */
  diff?: boolean;
}) {
  const [split, setSplit] = useState(start);
  const [marking, setMarking] = useState(false);
  /** Differences up to this size (of 255) are not marked: compression changes nearly every pixel a little. */
  const [ignore, setIgnore] = useState(8);
  const [found, setFound] = useState<DiffResult | 'bad' | null>(null);
  const [zoom, setZoom] = useState<(typeof ZOOMS)[number]>(0);
  const [sizes, setSizes] = useState<[PicSize, PicSize] | 'bad' | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  /** What is in the middle of the view, as a share of the picture, to keep it there when zooming. */
  const middle = useRef({ x: 0.5, y: 0.5 });
  const pan = useRef<{ x: number; y: number; left: number; top: number } | null>(null);

  useEffect(() => {
    let live = true;
    // The old size stays until the new one is known, so a new result doesn't flash.
    Promise.all([measure(before.src), measure(after.src)]).then((s) => live && setSizes(s), () => live && setSizes('bad'));
    return () => { live = false; };
  }, [before.src, after.src]);

  const box = sizes && sizes !== 'bad' ? compareBox(...sizes) : null;

  /** Cut both pictures at the divider (transparent pictures must not show the other one through). */
  const place = useCallback(() => {
    const s = scroller.current, st = stage.current;
    if (!s || !st) return;
    st.style.setProperty('--x', `${s.scrollLeft + (split / 100) * s.clientWidth}px`);
  }, [split]);
  useLayoutEffect(() => {
    place();
    const s = scroller.current;
    if (!s) return;
    const ro = new ResizeObserver(place);
    ro.observe(s);
    return () => ro.disconnect();
  }, [place, box?.width, zoom]);
  useLayoutEffect(() => {
    const s = scroller.current;
    if (!s || !zoom) return;
    s.scrollTo(middle.current.x * s.scrollWidth - s.clientWidth / 2, middle.current.y * s.scrollHeight - s.clientHeight / 2);
  }, [zoom, box?.width, box?.height]);

  const onScroll = () => {
    const s = scroller.current!;
    middle.current = { x: (s.scrollLeft + s.clientWidth / 2) / s.scrollWidth, y: (s.scrollTop + s.clientHeight / 2) / s.scrollHeight };
    place();
  };

  const moveTo = (clientX: number) => {
    const s = scroller.current!, r = s.getBoundingClientRect();
    setSplit(clamp(((clientX - r.left) / s.clientWidth) * 100));
  };
  const lineDrag = (e: React.PointerEvent) => {
    if (e.type === 'pointerdown') { if (e.button) return; e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); }
    else if (e.currentTarget.hasPointerCapture(e.pointerId)) moveTo(e.clientX);
  };
  const viewDrag = (e: React.PointerEvent) => {
    const s = scroller.current!;
    if (e.type === 'pointerdown') {
      if (e.button || (zoom && e.pointerType === 'touch')) return; // zoomed: the browser scrolls for fingers
      e.currentTarget.setPointerCapture(e.pointerId);
      if (zoom) pan.current = { x: e.clientX, y: e.clientY, left: s.scrollLeft, top: s.scrollTop };
      else if (!marking) moveTo(e.clientX);
    } else if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      if (!zoom) { if (!marking) moveTo(e.clientX); }
      else if (pan.current) s.scrollTo(pan.current.left - (e.clientX - pan.current.x), pan.current.top - (e.clientY - pan.current.y));
    }
  };
  const keys = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 1 : 5;
    const to = { ArrowLeft: split - step, ArrowDown: split - step, ArrowRight: split + step, ArrowUp: split + step, Home: 0, End: 100 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    setSplit(clamp(to));
  };

  if (sizes === 'bad') return <p className="engine bad" role="alert"><AlertCircle size={14} />{ui.cmpBad}</p>;
  if (!sizes || !box) return <div className="stagewrap checker cmp-wait"><Loader2 className="spin" size={24} aria-label={ui.processing} /></div>;

  const dim = (s: PicSize) => (s.width ? `${s.width}×${s.height}` : '');
  const zoomed = (box.width * zoom) / devicePixelRatio;
  return (
    <div className="cmp">
      <div className="stagebar">
        {diff && (
          <div className="seg cmp-zoom" role="radiogroup" aria-label={ui.cmpView}>
            {[false, true].map((m) => <button key={String(m)} type="button" role="radio" aria-checked={marking === m} onClick={() => setMarking(m)}>{m ? ui.cmpDiff : ui.cmpSlide}</button>)}
          </div>
        )}
        <div className="seg cmp-zoom" role="radiogroup" aria-label={ui.cmpZoom}>
          {ZOOMS.map((z) => <button key={z} type="button" role="radio" aria-checked={zoom === z} onClick={() => setZoom(z)}>{z ? `${z * 100}%` : ui.cmpFit}</button>)}
        </div>
        <span className="sp" />
        <span className="dim">{info ?? <>{dim(sizes[0])}{dim(sizes[1]) && dim(sizes[0]) !== dim(sizes[1]) ? ` → ${dim(sizes[1])}` : ''}</>}</span>
      </div>
      <div className="stagewrap checker cmp-wrap">
        <div className="cmp-view" style={{ width: zoom ? `min(100%, ${zoomed}px)` : fitWidth(box.width, box.height) }}>
          <div ref={scroller} className={`cmp-scroll${zoom ? ' zoom' : marking ? ' still' : ''}`} onScroll={onScroll} onPointerDown={viewDrag} onPointerMove={viewDrag}>
            <div ref={stage} className={`cmp-stage${zoom > 1 ? ' px' : ''}`} style={{ width: zoom ? zoomed : '100%', aspectRatio: `${box.width} / ${box.height}` }}>
              {marking ? <DiffLayer before={before.src} after={after.src} box={box} ignore={ignore} label={ui.cmpDiff} onResult={setFound} /> : <>
              <Picture className="cmp-a" src={before.src} alt={`${labels[0]}: ${before.name}`} />
              <Picture className="cmp-b" src={after.src} alt={`${labels[1]}: ${after.name}`} style={background ? { background } : undefined} />
              </>}
            </div>
          </div>
          {!marking && <>
          <span className="cmp-tag" style={{ left: 8, opacity: split < 12 ? 0 : 1 }}>{labels[0]}</span>
          <span className="cmp-tag" style={{ right: 8, opacity: split > 88 ? 0 : 1 }}>{labels[1]}</span>
          <div className="cmp-line" style={{ left: `${split}%` }} tabIndex={0} role="slider" aria-label={ui.cmpSlider} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(split)}
            onKeyDown={keys} onPointerDown={lineDrag} onPointerMove={lineDrag}><i><ChevronsLeftRight size={18} /></i></div>
          </>}
        </div>
        {overlay}
      </div>
      {marking && (
        <div className="cmp-diff">
          <p role="status">{found === null ? ui.processing : found === 'bad' ? ui.cmpBad : found.identical ? ui.cmpSame : found.share ? ui.cmpShare.replace('{p}', percent(found.share)) : ui.cmpBelow}</p>
          <label htmlFor="cmpig">{ui.cmpIgnore}<input id="cmpig" type="range" min={0} max={64} value={ignore} onChange={(e) => setIgnore(+e.target.value)} /><output>{ignore}</output></label>
        </div>
      )}
      <p className="hint">{marking ? ui.cmpHintDiff : zoom ? ui.cmpHintZoom : ui.cmpHint}{!box.sameShape && ` ${ui.cmpShape}`}</p>
    </div>
  );
}
