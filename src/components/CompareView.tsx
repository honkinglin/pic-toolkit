import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AlertCircle, ChevronsLeftRight, Loader2 } from 'lucide-react';
import { compareBox, type PicSize } from '@core';
import type { Dict } from '../i18n';

const ZOOMS = [0, 1, 2, 4] as const; // 0: fit to the window
const clamp = (v: number) => Math.min(100, Math.max(0, v));

export interface Side { url: string; name: string }

async function measure(url: string): Promise<PicSize> {
  const img = new Image();
  img.src = url;
  await img.decode();
  return { width: img.naturalWidth, height: img.naturalHeight };
}

/**
 * Two pictures on top of each other with a divider to drag. The divider belongs to the visible area, not
 * to the picture, so it stays in reach when zoomed in: there, dragging the picture moves it around and the
 * divider has its own handle.
 */
export default function CompareView({ before, after, ui }: { before: Side; after: Side; ui: Dict['ui'] }) {
  const [split, setSplit] = useState(50);
  const [zoom, setZoom] = useState<(typeof ZOOMS)[number]>(0);
  const [sizes, setSizes] = useState<[PicSize, PicSize] | 'bad' | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  /** What is in the middle of the view, as a share of the picture, to keep it there when zooming. */
  const middle = useRef({ x: 0.5, y: 0.5 });
  const pan = useRef<{ x: number; y: number; left: number; top: number } | null>(null);

  useEffect(() => {
    let live = true;
    setSizes(null);
    Promise.all([measure(before.url), measure(after.url)]).then((s) => live && setSizes(s), () => live && setSizes('bad'));
    return () => { live = false; };
  }, [before.url, after.url]);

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
      else moveTo(e.clientX);
    } else if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      if (!zoom) moveTo(e.clientX);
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
        <div className="seg cmp-zoom" role="radiogroup" aria-label={ui.cmpZoom}>
          {ZOOMS.map((z) => <button key={z} type="button" role="radio" aria-checked={zoom === z} onClick={() => setZoom(z)}>{z ? `${z * 100}%` : ui.cmpFit}</button>)}
        </div>
        <span className="sp" />
        <span className="dim">{dim(sizes[0])}{dim(sizes[1]) && dim(sizes[0]) !== dim(sizes[1]) ? ` → ${dim(sizes[1])}` : ''}</span>
      </div>
      <div className="stagewrap checker cmp-wrap">
        <div className="cmp-view" style={{ width: zoom ? `min(100%, ${zoomed}px)` : `min(100%, ${box.width}px, ${(62 * box.width) / box.height}vh)` }}>
          <div ref={scroller} className={`cmp-scroll${zoom ? ' zoom' : ''}`} onScroll={onScroll} onPointerDown={viewDrag} onPointerMove={viewDrag}>
            <div ref={stage} className={`cmp-stage${zoom > 1 ? ' px' : ''}`} style={{ width: zoom ? zoomed : '100%', aspectRatio: `${box.width} / ${box.height}` }}>
              <img className="cmp-a" src={before.url} alt={`${ui.cmpBefore}: ${before.name}`} draggable={false} />
              <img className="cmp-b" src={after.url} alt={`${ui.cmpAfter}: ${after.name}`} draggable={false} />
            </div>
          </div>
          <span className="up-tag" style={{ left: 8, opacity: split < 12 ? 0 : 1 }}>{ui.cmpBefore}</span>
          <span className="up-tag" style={{ right: 8, opacity: split > 88 ? 0 : 1 }}>{ui.cmpAfter}</span>
          <div className="cmp-line" style={{ left: `${split}%` }} tabIndex={0} role="slider" aria-label={ui.cmpSlider} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(split)}
            onKeyDown={keys} onPointerDown={lineDrag} onPointerMove={lineDrag}><i><ChevronsLeftRight size={18} /></i></div>
        </div>
      </div>
      <p className="hint">{zoom ? ui.cmpHintZoom : ui.cmpHint}{!box.sameShape && ` ${ui.cmpShape}`}</p>
    </div>
  );
}
