import { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  ArrowUpRight, Check, Circle, Copy, Download, Highlighter, ListOrdered, Loader2, MousePointer2, Pencil, Redo2, ShieldCheck,
  SlidersHorizontal, Square, SquarePlus, Trash2, Type, Undo2, X,
} from 'lucide-react';
import {
  dragHandle, drawMarks, encodeBitmap, fitText, fontSize, IDENTITY, inkOn, loadImage, MARK_FONT, MARK_LINE, MARK_SIZE, MARK_WEIGHT, markAt, markBox,
  markHandles, markUnit, moveMark, orientToCanvas, replaceExtension, straighten, type LoadedImage, type Mark, type MarkKind, type Pt, type StillFormat,
} from '@core';
import Dropzone from './Dropzone';
import { saveBlob } from '../lib/download';
import { useEngine } from '../lib/useEngine';
import { merged, usePersisted } from '../lib/usePersisted';
import type { Dict } from '../i18n';

type Fmt = Exclude<StillFormat, 'avif'>;
type Tool = 'select' | MarkKind;
const FORMATS: [Fmt, string][] = [['png', 'PNG'], ['jpeg', 'JPG'], ['webp', 'WebP']];
const TOOLS: [Tool, typeof Square][] = [
  ['select', MousePointer2], ['arrow', ArrowUpRight], ['rect', Square], ['ellipse', Circle], ['text', Type], ['step', ListOrdered], ['highlight', Highlighter], ['pen', Pencil],
];
const COLORS = ['#ef4444', '#facc15', '#22c55e', '#2563eb', '#111111', '#ffffff'];
/** Remembered between visits. The highlighter keeps its own color: yellow by default, not red. */
const STYLE = { color: '#ef4444', size: 3, hlColor: '#facc15', hlSize: 3, plate: false };
const formatOf = (f: File): Fmt => (f.type === 'image/jpeg' ? 'jpeg' : f.type === 'image/webp' ? 'webp' : 'png');

let ruler: CanvasRenderingContext2D | null = null;
const measure = (line: string) => {
  if (!ruler) { ruler = document.createElement('canvas').getContext('2d')!; ruler.font = `${MARK_WEIGHT} 100px ${MARK_FONT}`; }
  return ruler.measureText(line).width / 100;
};

/** Undo history. `tag`: what the last change was, so that dragging a slider makes one entry and not fifty. */
interface Doc { marks: Mark[]; past: Mark[][]; future: Mark[][]; tag: string }
const EMPTY: Doc = { marks: [], past: [], future: [], tag: '' };

export default function AnnotateTool({ ui }: { ui: Dict['ui'] }) {
  const [file, setFile] = useState<File | null>(null);
  const [img, setImg] = useState<LoadedImage | null>(null);
  const [doc, setDoc] = useState<Doc>(EMPTY);
  const [tool, setTool] = useState<Tool>('arrow');
  const [sel, setSel] = useState<number | null>(null);
  const [style, setStyle] = usePersisted('annotate.style', STYLE, merged(STYLE));
  /** The text being typed: its index, and the marks before it changed. */
  const [editing, setEditing] = useState<{ i: number; before: Mark[] } | null>(null);
  const [format, setFormat] = useState<Fmt>('png');
  const [quality, setQuality] = useState(90);
  const [busy, setBusy] = useState<'save' | 'copy' | null>(null);
  const [copied, setCopied] = useState<boolean | 'failed'>(false);
  /** Screen pixels per image pixel. */
  const [view, setView] = useState(1);
  const preview = useRef<HTMLCanvasElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  /** The mark being drawn, moved or reshaped. */
  const drag = useRef<{ id: number; mode: 'new' | 'move' | number; i: number; from: Pt; start: Mark; m: Mark; before: Mark[]; again: boolean; moved: boolean } | null>(null);
  /** The click that ends typing doesn't also place a new text. */
  const skipClick = useRef(false);
  const finished = useRef<typeof editing>(null);
  useEngine(format);

  const { marks } = doc;
  const base = useMemo(() => (img ? orientToCanvas(img, IDENTITY) : null), [img]);
  const W = base?.width ?? 1, H = base?.height ?? 1;
  const unit = markUnit(W, H);
  const tall = H > W * 2.2;
  const scale = Math.min(1, 1600 / W, Math.sqrt(6e6 / (W * H)));
  const picked = sel === null ? undefined : marks[sel];

  useEffect(() => () => img?.close(), [img]);

  useEffect(() => {
    const c = preview.current;
    if (!c || !base) return;
    const w = Math.round(W * scale), h = Math.round(H * scale);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const ctx = c.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(base, 0, 0, w, h);
    drawMarks(ctx, marks, unit, measure, scale, editing?.i);
  }, [base, marks, editing?.i]); // eslint-disable-line

  useEffect(() => {
    if (!stage.current) return;
    const o = new ResizeObserver(([e]) => setView(e!.contentRect.width / W));
    o.observe(stage.current);
    return () => o.disconnect();
  }, [base]); // eslint-disable-line

  const pick = async (files: File[]) => {
    const f = files[0]!;
    setImg(await loadImage(f));
    setFile(f); setDoc(EMPTY); setSel(null); setEditing(null); setFormat(formatOf(f));
  };

  // ---------- changes and history ----------
  const show = (next: Mark[]) => setDoc((d) => ({ ...d, marks: next }));
  const commit = (next: Mark[], before: Mark[], tag = '') => setDoc((d) => ({
    marks: next, future: [], tag, past: tag && tag === d.tag ? d.past : [...d.past.slice(-99), before],
  }));
  const step = (back: boolean) => {
    setSel(null);
    setDoc((d) => {
      const [from, to] = back ? [d.past, d.future] : [d.future, d.past];
      if (!from.length) return d;
      const rest = from.slice(0, -1), other = [...to, d.marks];
      return { marks: from[from.length - 1]!, past: back ? rest : other, future: back ? other : rest, tag: '' };
    });
  };
  const put = (i: number, m: Mark) => marks.map((x, k) => (k === i ? m : x));
  const del = (i: number) => {
    const inside = stage.current?.contains(document.activeElement);
    commit(marks.filter((_, k) => k !== i), marks);
    setSel(null);
    if (inside) addButton.current?.focus();
  };

  // ---------- color and size: of the selected mark, and of the next one ----------
  const hl = (picked?.kind ?? tool) === 'highlight';
  const now = picked ?? { color: hl ? style.hlColor : style.color, size: hl ? style.hlSize : style.size, plate: style.plate };
  const restyle = (p: Partial<Pick<Mark, 'color' | 'size' | 'plate'>>) => {
    setStyle((s) => ({
      ...s,
      ...(p.color !== undefined && { [hl ? 'hlColor' : 'color']: p.color }), ...(p.size !== undefined && { [hl ? 'hlSize' : 'size']: p.size }),
      ...(p.plate !== undefined && { plate: p.plate }),
    }));
    if (sel === null || !picked) return;
    const m = { ...picked, ...p };
    commit(put(sel, m.kind === 'text' ? fitText(m, W, H, unit, measure) : m), marks, `${Object.keys(p)[0]}:${sel}`);
  };
  const create = (kind: MarkKind, pts: Pt[]): Mark => ({
    kind, pts, color: kind === 'highlight' ? style.hlColor : style.color, size: kind === 'highlight' ? style.hlSize : style.size,
    ...(kind === 'text' && { text: '', plate: style.plate }),
  });

  // ---------- typing ----------
  const edit = (i: number, list: Mark[], before: Mark[]) => {
    // Render the field at once: phones open the keyboard only if it gets the focus during the tap.
    flushSync(() => { show(list); setSel(i); setEditing({ i, before }); });
    area.current?.focus();
    area.current?.select();
  };
  const finish = () => {
    // Closing the field can also blur it: count that once.
    if (!editing || finished.current === editing) return;
    finished.current = editing;
    const { i, before } = editing, m = marks[i]!, old = before[i];
    setEditing(null);
    if (!m.text?.trim()) {
      setSel(null);
      if (old) commit(marks.filter((_, k) => k !== i), before);
      else show(before);
    } else if (m.text !== old?.text) commit(marks, before);
  };

  // ---------- pointer ----------
  const at = (e: { clientX: number; clientY: number }): Pt => {
    const b = stage.current!.getBoundingClientRect(), k = W / b.width;
    return { x: Math.max(0, Math.min(W, (e.clientX - b.left) * k)), y: Math.max(0, Math.min(H, (e.clientY - b.top) * k)) };
  };
  const reach = (e: React.PointerEvent | React.MouseEvent) => ((e.nativeEvent as PointerEvent).pointerType === 'touch' ? 14 : 6) / view;

  const onDown = (e: React.PointerEvent<HTMLDivElement>) => {
    skipClick.current = false;
    if (e.button !== 0 || drag.current) return;
    if (editing) { skipClick.current = true; finish(); return; }
    e.preventDefault();
    (document.activeElement as HTMLElement | null)?.blur?.();
    const p = at(e);
    const begin = (mode: 'new' | 'move', i: number, m: Mark) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { id: e.pointerId, mode, i, from: p, start: m, m, before: marks, again: sel === i, moved: false };
    };
    // While drawing, only the mark just drawn can be grabbed; "select" (and text, for texts) grabs any.
    const top = markAt(marks, p, reach(e), unit, measure);
    const i = tool === 'select' || (tool === 'text' && marks[top]?.kind === 'text') ? top
      : sel !== null && markAt([marks[sel]!], p, reach(e), unit, measure) === 0 ? sel : -1;
    if (i >= 0) { begin('move', i, marks[i]!); setSel(i); return; }
    setSel(null);
    if (tool === 'select' || tool === 'text') return; // text is placed by the click
    const m = create(tool, tool === 'step' || tool === 'pen' ? [p] : [p, p]);
    begin('new', marks.length, m);
    show([...marks, m]);
  };
  const onHandle = (h: number) => (e: React.PointerEvent) => {
    if (e.button !== 0 || drag.current || sel === null) return;
    e.preventDefault(); e.stopPropagation();
    stage.current!.setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, mode: h, i: sel, from: at(e), start: marks[sel]!, m: marks[sel]!, before: marks, again: false, moved: false };
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const p = at(e), far = Math.hypot(p.x - d.from.x, p.y - d.from.y) * view;
    if (!d.moved && far < 3) return; // a click
    d.moved = true;
    if (d.mode === 'move' || (d.mode === 'new' && d.m.kind === 'step')) d.m = moveMark(d.start, p.x - d.from.x, p.y - d.from.y, W, H, unit, measure);
    else if (typeof d.mode === 'number') d.m = dragHandle(d.start, d.mode, p, e.shiftKey);
    else if (d.m.kind === 'pen') {
      const last = d.m.pts[d.m.pts.length - 1]!;
      if (Math.hypot(p.x - last.x, p.y - last.y) * view < 2) return;
      d.m = { ...d.m, pts: [...d.m.pts, p] };
    } else if (d.m.kind === 'highlight' && !e.shiftKey) {
      // Mostly level strokes, as over a line of text, come out level.
      const a = d.from, level = Math.abs(p.y - a.y) < Math.abs(p.x - a.x) * 0.12;
      d.m = { ...d.m, pts: [a, level ? { x: p.x, y: a.y } : p] };
    } else d.m = { ...d.m, pts: [d.from, e.shiftKey ? straighten(d.from, p, d.m.kind) : p] };
    show(d.mode === 'new' ? [...d.before, d.m] : d.before.map((x, k) => (k === d.i ? d.m : x)));
  };
  const onUp = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    const isNew = d.mode === 'new';
    if (e.type === 'pointercancel' || (isNew && !d.moved && d.m.kind !== 'step' && d.m.kind !== 'pen')) { show(d.before); return; }
    if (isNew) {
      commit([...d.before, d.m], d.before);
      // Strokes stay unselected, so the next one can start on top of this one.
      if (d.m.kind !== 'pen' && d.m.kind !== 'highlight') setSel(d.i);
    } else if (d.moved) commit(d.before.map((x, k) => (k === d.i ? d.m : x)), d.before);
  };
  const onClick = (e: React.MouseEvent) => {
    if (skipClick.current || editing || (e.target as HTMLElement).closest('textarea')) { skipClick.current = false; return; }
    const p = at(e), i = markAt(marks, p, reach(e), unit, measure);
    if (marks[i]?.kind === 'text') {
      // Click a text to edit it: at once with the text tool, the second time with "select". Not after dragging it.
      if (clicked.current && (tool === 'text' || clicked.current.again)) edit(i, marks, marks);
    } else if (tool === 'text') {
      const m = create('text', [{ x: p.x, y: p.y - (fontSize(style.size, unit) * MARK_LINE) / 2 }]);
      edit(marks.length, [...marks, fitText(m, W, H, unit, measure)], marks);
    }
  };
  /** Set between pointerup and click when a mark was clicked without moving it. */
  const clicked = useRef<{ again: boolean } | null>(null);

  // ---------- keyboard ----------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (!file || el.closest('input:not([type=range]):not([type=checkbox]), select, textarea') || drag.current) return;
      if ((e.key === 'z' || e.key === 'Z' || e.key === 'y') && (e.metaKey || e.ctrlKey)) { e.preventDefault(); step(e.key === 'z' && !e.shiftKey); return; }
      if (sel === null || !picked) return;
      if (e.key === 'Escape') setSel(null);
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); del(sel); }
      // Arrows and Enter mean something else on buttons and sliders.
      if (el !== document.body && !stage.current?.contains(el)) return;
      if (e.key === 'Enter' && picked.kind === 'text') { e.preventDefault(); edit(sel, marks, marks); return; }
      const dir = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key];
      if (!dir || e.metaKey || e.ctrlKey || e.altKey) return;
      e.preventDefault();
      const by = Math.max(1, Math.round(Math.max(W, H) / 100)), h = markHandles(picked);
      if (!e.shiftKey) commit(put(sel, moveMark(picked, dir[0] * by, dir[1] * by, W, H, unit, measure)), marks);
      else if (h.length) {
        const k = picked.kind === 'arrow' ? 1 : 2, q = h[k]!;
        commit(put(sel, dragHandle(picked, k, { x: Math.max(0, Math.min(W, q.x + dir[0] * by)), y: Math.max(0, Math.min(H, q.y + dir[1] * by)) })), marks);
      } else commit(put(sel, { ...picked, size: Math.max(MARK_SIZE.min, Math.min(MARK_SIZE.max, picked.size + (dir[0] || -dir[1]))) }), marks);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  /** The current tool's mark in the middle, for keyboards. */
  const add = () => {
    const kind = tool === 'select' ? 'arrow' : tool, x = W / 2, y = H / 2, r = Math.min(W, H) / 8, i = marks.length;
    const m = create(kind, kind === 'step' || kind === 'text' ? [{ x, y }] : kind === 'highlight' || kind === 'pen' ? [{ x: x - r, y }, { x: x + r, y }] : [{ x: x - r, y: y + r }, { x: x + r, y: y - r }]);
    if (kind === 'text') { edit(i, [...marks, m], marks); return; }
    flushSync(() => { commit([...marks, m], marks); setSel(i); });
    stage.current?.querySelectorAll<HTMLElement>('.an-box')[i]?.focus();
  };

  // ---------- result ----------
  const render = async (fmt: Fmt) => {
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(base!, 0, 0);
    drawMarks(ctx, marks, unit, measure);
    return encodeBitmap(await createImageBitmap(c), { format: fmt, quality: quality / 100, background: fmt === 'jpeg' ? '#ffffff' : undefined });
  };
  const save = async () => {
    setBusy('save');
    try { saveBlob(await render(format), replaceExtension(file!.name, `annotated.${format === 'jpeg' ? 'jpg' : format}`)); }
    catch (e) { console.error(e); }
    finally { setBusy(null); }
  };
  const copy = async () => {
    setBusy('copy');
    try {
      // Pass a promise so Safari keeps the user gesture while the image renders.
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': render('png') })]);
      setCopied(true);
    } catch (e) { console.error(e); setCopied('failed'); }
    finally { setBusy(null); setTimeout(() => setCopied(false), 1800); }
  };

  if (!file || !img) return <Dropzone onFiles={pick} ui={ui} multiple={false} />;
  const pct = (v: number, t: number) => `${(v / t) * 100}%`;
  const typing = editing && marks[editing.i];
  const rows = (typing?.text ?? '').split('\n');
  const hint = tool === 'select' || tool === 'text' || tool === 'step' ? ui[`anHint_${tool}`] : tool === 'pen' ? ui.anHint_free : ui.anHint_draw;

  return (
    <div className="work img-first">
      <div className="col">
        <div className="stagebar an-tools">
          <div role="radiogroup" aria-label={ui.anTool}>
            {TOOLS.map(([t, Icon]) => (
              <button key={t} type="button" role="radio" className="iconbtn" aria-checked={tool === t} aria-label={ui[`an_${t}`]} title={ui[`an_${t}`]}
                onClick={() => { setTool(t); setSel(null); }}><Icon size={18} /></button>
            ))}
          </div>
          <div className="act">
            <button type="button" className="iconbtn" title={ui.undo} aria-label={ui.undo} disabled={!doc.past.length} onClick={() => step(true)}><Undo2 size={18} /></button>
            <button type="button" className="iconbtn" title={ui.anRedo} aria-label={ui.anRedo} disabled={!doc.future.length} onClick={() => step(false)}><Redo2 size={18} /></button>
            <button ref={addButton} type="button" className="iconbtn" title={ui.anAdd} aria-label={ui.anAdd} onClick={add}><SquarePlus size={18} /></button>
            <button type="button" className="iconbtn" title={ui.anDelete} aria-label={ui.anDelete} disabled={!picked} onClick={() => del(sel!)}><X size={18} /></button>
            <button type="button" className="iconbtn" title={ui.anClear} aria-label={ui.anClear} disabled={!marks.length} onClick={() => { commit([], marks); setSel(null); }}><Trash2 size={18} /></button>
          </div>
        </div>
        <div className="an-style">
          <div className="swatches" role="radiogroup" aria-label={ui.color}>
            {COLORS.map((c) => <button key={c} type="button" role="radio" aria-checked={now.color === c} aria-label={c} title={c} className="sw" style={{ '--sw': c } as React.CSSProperties} onClick={() => restyle({ color: c })} />)}
            <input type="color" className="sw" aria-label={ui.custom} title={ui.custom} data-on={!COLORS.includes(now.color)} value={COLORS.includes(now.color) ? '#a855f7' : now.color} onChange={(e) => restyle({ color: e.target.value })} />
          </div>
          <label className="size">{ui.anSize}<input type="range" min={MARK_SIZE.min} max={MARK_SIZE.max} value={now.size} onChange={(e) => restyle({ size: +e.target.value })} /></label>
          {(picked?.kind ?? tool) === 'text' && <label className="check"><input type="checkbox" checked={!!now.plate} onChange={(e) => restyle({ plate: e.target.checked })} />{ui.anPlate}</label>}
        </div>
        <div className={`stagewrap checker${tall ? ' an-tall' : ''}`} tabIndex={tall ? 0 : undefined} role={tall ? 'group' : undefined} aria-label={tall ? file.name : undefined}>
          <div ref={stage} className={`stage an-stage ${tool}`} onPointerDown={(e) => { clicked.current = null; onDown(e); }} onPointerMove={onMove} onPointerCancel={onUp} onClick={onClick}
            onPointerUp={(e) => { const d = drag.current; if (d && !d.moved && d.mode === 'move') clicked.current = { again: d.again }; onUp(e); }}>
            <canvas ref={preview} className="rd-canvas" aria-label={file.name} />
            {marks.map((m, i) => {
              if (editing?.i === i) return null;
              const b = markBox(m, unit, measure), kind = ui[`an_${m.kind}`];
              return (
                <div key={i} className={`an-box${sel === i ? ' on' : ''}${m.kind === 'rect' || m.kind === 'ellipse' || m.kind === 'arrow' ? ' hollow' : ''}`} tabIndex={0} role="application" onFocus={() => setSel(i)}
                  aria-label={`${ui.anKeys.replace('{i}', String(i + 1)).replace('{kind}', m.text ? `${kind} “${m.text}”` : kind)}${m.text ? ` ${ui.anKeysText}` : ''}`}
                  style={{ left: pct(b.x, W), top: pct(b.y, H), width: pct(b.w, W), height: pct(b.h, H) }} />
              );
            })}
            {picked && !editing && markHandles(picked).map((p, h) => <b key={h} className="hd an-hd" style={{ left: pct(p.x, W), top: pct(p.y, H) }} onPointerDown={onHandle(h)} />)}
            {typing && (
              <textarea ref={area} className="an-text" aria-label={ui.an_text} value={typing.text} spellCheck={false} autoCapitalize="off" wrap="off"
                style={{
                  left: pct(typing.pts[0]!.x, W), top: pct(typing.pts[0]!.y, H), fontFamily: MARK_FONT, fontWeight: MARK_WEIGHT,
                  color: typing.plate ? inkOn(typing.color) : typing.color, caretColor: typing.plate ? inkOn(typing.color) : typing.color,
                  background: typing.plate ? typing.color : undefined, textShadow: typing.plate ? undefined : `0 0 2px ${inkOn(typing.color)}, 0 0 1px ${inkOn(typing.color)}`,
                  width: Math.max(2, ...rows.map(measure)) * 16 + 14, height: rows.length * 16 * MARK_LINE, transform: `scale(${(fontSize(typing.size, unit) * view) / 16})`,
                }}
                onPointerDown={(e) => e.stopPropagation()} onBlur={finish}
                onChange={(e) => show(put(editing.i, fitText({ ...typing, text: e.target.value }, W, H, unit, measure)))}
                onKeyDown={(e) => { if (e.key === 'Escape' && !e.nativeEvent.isComposing) { e.preventDefault(); const i = editing.i; flushSync(finish); stage.current?.querySelectorAll<HTMLElement>('.an-box')[i]?.focus(); } }} />
            )}
          </div>
        </div>
        <p className="an-hint" role="status">{hint}{tall && <span className="tall"> {ui.anTall}</span>}</p>
        <Dropzone onFiles={pick} ui={ui} multiple={false} compact label={ui.changeImage} />
      </div>

      <aside className="panel" aria-label={ui.settings}>
        <h2><SlidersHorizontal size={17} />{ui.settings}</h2>
        <div className="field">
          <span className="lbl" id="af">{ui.format}</span>
          <div className="seg" role="radiogroup" aria-labelledby="af">
            {FORMATS.map(([f, l]) => <button key={f} type="button" role="radio" aria-checked={format === f} onClick={() => setFormat(f)}>{l}</button>)}
          </div>
        </div>
        {format !== 'png' && (
          <div className="field">
            <label htmlFor="aq">{ui.quality}<output>{quality}</output></label>
            <input id="aq" type="range" min={1} max={100} value={quality} onChange={(e) => setQuality(+e.target.value)} />
          </div>
        )}
        {W * H < img.width * img.height && <p className="engine">{ui.scaledDown}</p>}
        <button className="btn primary wide" disabled={!!busy || !marks.length} onClick={() => void save()}>
          {busy === 'save' ? <><Loader2 className="spin" size={18} />{ui.exporting}</> : <><Download size={17} />{ui.download}</>}
        </button>
        {typeof ClipboardItem !== 'undefined' && (
          <button className="btn wide" disabled={!!busy || !marks.length} onClick={() => void copy()}>
            {copied === true ? <Check size={17} /> : busy === 'copy' ? <Loader2 className="spin" size={17} /> : <Copy size={17} />}
            {copied === true ? ui.copied : copied === 'failed' ? ui.btCopyFailed : ui.btCopy}
          </button>
        )}
        <p className="priv"><ShieldCheck size={16} />{ui.rdPrivacy}</p>
      </aside>
    </div>
  );
}
