import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, Loader2, Maximize, RotateCcw, RotateCw, ScanLine, ShieldCheck, SlidersHorizontal, X } from 'lucide-react';
import {
  buildPdf, canvasScale, detectDocument, encodeBitmap, enhanceScan, insetQuad, loadImage, makeZip, moveItem, pageSize, replaceExtension, rotate, toGray, warpQuad,
  type LoadedImage, type PdfPage, type Pixels, type Quad, type Rotation, type ScanFilter, type ScanShape,
} from '@core';
import Dropzone from './Dropzone';
import { saveBlob } from '../lib/download';
import { useEngine } from '../lib/useEngine';
import { useReorder } from '../lib/useReorder';
import type { Dict } from '../i18n';

interface Page { id: number; file: File; url: string; img: LoadedImage; small: Pixels; k: number; quad: Quad; rot: Rotation; thumb?: string; /** settings the thumb was made with */ key?: string }
type Out = 'pdf' | 'jpeg' | 'png';
let seq = 0;

const FILTERS: ScanFilter[] = ['enhance', 'original', 'gray', 'bw'];
const SMALL = 1200; // working copy for previews
const LOUPE = 112;

function pixelsOf(img: LoadedImage, maxSide: number): { px: Pixels; k: number } {
  const k = Math.min(1, maxSide / Math.max(img.width, img.height), maxSide > SMALL ? canvasScale(img.width, img.height) : 1);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img.source, 0, 0, c.width, c.height);
  const d = ctx.getImageData(0, 0, c.width, c.height);
  return { px: { data: d.data, width: d.width, height: d.height }, k };
}

/** Look for the sheet of paper on a ~256 px copy; fall back to a frame just inside the photo. */
function detect(img: LoadedImage): Quad {
  const { px, k } = pixelsOf(img, 256);
  const q = detectDocument(toGray(px.data, px.width, px.height), px.width, px.height);
  return q ? (q.map((p) => ({ x: p.x / k, y: p.y / k })) as Quad) : insetQuad(img.width, img.height);
}

/** Flatten + filter + rotate one page from `src` (whose pixels are `k` × the original's). */
function render(src: Pixels, k: number, quad: Quad, rot: Rotation, filter: ScanFilter, shape: ScanShape, maxSide: number): HTMLCanvasElement {
  const q = quad.map((p) => ({ x: p.x * k, y: p.y * k })) as Quad;
  const { width, height } = pageSize(q, shape, maxSide);
  const data = warpQuad(src, q, width, height);
  enhanceScan(data, width, height, filter);
  const flat = document.createElement('canvas');
  flat.width = width; flat.height = height;
  flat.getContext('2d')!.putImageData(new ImageData(data, width, height), 0, 0);
  if (!rot) return flat;
  const out = document.createElement('canvas');
  const side = rot === 90 || rot === 270;
  out.width = side ? height : width; out.height = side ? width : height;
  const ctx = out.getContext('2d')!;
  ctx.translate(out.width / 2, out.height / 2);
  ctx.rotate((rot * Math.PI) / 180);
  ctx.drawImage(flat, -width / 2, -height / 2);
  return out;
}

export default function ScanTool({ ui }: { ui: Dict['ui'] }) {
  const [pages, setPages] = useState<Page[]>([]);
  const [sel, setSel] = useState(0);
  const [filter, setFilter] = useState<ScanFilter>('enhance');
  const [shape, setShape] = useState<ScanShape>('auto');
  const [out, setOut] = useState<Out>('pdf');
  const [pdfSize, setPdfSize] = useState<'a4' | 'fit'>('a4');
  const [reading, setReading] = useState(false);
  const [busy, setBusy] = useState<{ done: number; total: number } | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  const preview = useRef<HTMLCanvasElement>(null);
  const loupe = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ corner: number; stage: DOMRect } | null>(null);
  useEngine('jpeg');

  const page = pages[Math.min(sel, pages.length - 1)];
  const patch = (id: number, x: Partial<Page>) => setPages((p) => p.map((g) => (g.id === id ? { ...g, ...x } : g)));
  const move = (from: number, to: number) => { setPages((p) => moveItem(p, from, to)); setSel(to); };
  const { tileProps, tileClass } = useReorder(move);

  useEffect(() => () => pages.forEach((p) => { URL.revokeObjectURL(p.url); p.img.close(); }), []); // eslint-disable-line

  const add = async (files: File[]) => {
    setReading(true);
    const fresh: Page[] = [];
    for (const file of files) {
      try {
        const img = await loadImage(file);
        const { px, k } = pixelsOf(img, SMALL);
        fresh.push({ id: ++seq, file, url: URL.createObjectURL(file), img, small: px, k, quad: detect(img), rot: 0 });
      } catch (e) { console.error(e); }
    }
    setReading(false);
    if (!fresh.length) return;
    setPages((p) => { setSel(p.length); return [...p, ...fresh]; });
  };
  const remove = (id: number) => setPages((p) => {
    const g = p.find((x) => x.id === id);
    if (g) { URL.revokeObjectURL(g.url); g.img.close(); }
    return p.filter((x) => x.id !== id);
  });

  // Thumbnails of the results (small and cheap); redone when a page or the look changes.
  useEffect(() => {
    for (const p of pages) {
      const key = `${filter}|${shape}|${p.rot}|${p.quad.map((c) => `${c.x | 0},${c.y | 0}`).join(';')}`;
      if (p.key === key) continue;
      const c = render(p.small, p.k, p.quad, p.rot, filter, shape, 220);
      patch(p.id, { thumb: c.toDataURL('image/jpeg', 0.8), key });
    }
  }, [pages, filter, shape]); // eslint-disable-line

  // Large preview of the selected page; lighter while a corner is being dragged.
  useEffect(() => {
    if (!page || !preview.current) return;
    const id = requestAnimationFrame(() => {
      const c = render(page.small, page.k, page.quad, page.rot, filter, shape, dragging !== null ? 520 : 1000);
      const p = preview.current!;
      p.width = c.width; p.height = c.height;
      p.getContext('2d')!.drawImage(c, 0, 0);
    });
    return () => cancelAnimationFrame(id);
  }, [page?.id, page?.quad, page?.rot, filter, shape, dragging]); // eslint-disable-line

  const drawLoupe = (pt: { x: number; y: number }) => {
    const c = loupe.current;
    if (!c || !page) return;
    const ctx = c.getContext('2d')!;
    const r = Math.max(page.img.width, page.img.height) * 0.035; // source radius shown
    ctx.clearRect(0, 0, LOUPE, LOUPE);
    ctx.drawImage(page.img.source, pt.x - r, pt.y - r, r * 2, r * 2, 0, 0, LOUPE, LOUPE);
    ctx.strokeStyle = '#3b5bff'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(LOUPE / 2, LOUPE / 2 - 12); ctx.lineTo(LOUPE / 2, LOUPE / 2 + 12); ctx.moveTo(LOUPE / 2 - 12, LOUPE / 2); ctx.lineTo(LOUPE / 2 + 12, LOUPE / 2); ctx.stroke();
  };

  const onCornerDown = (corner: number) => (e: React.PointerEvent) => {
    if (!page) return;
    e.preventDefault(); e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { corner, stage: (e.currentTarget as HTMLElement).closest('.sc-stage')!.getBoundingClientRect() };
    setDragging(corner);
    requestAnimationFrame(() => drawLoupe(page.quad[corner]!));
  };
  const onCornerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || !page) return;
    const x = Math.min(page.img.width, Math.max(0, ((e.clientX - d.stage.left) / d.stage.width) * page.img.width));
    const y = Math.min(page.img.height, Math.max(0, ((e.clientY - d.stage.top) / d.stage.height) * page.img.height));
    const quad = page.quad.map((p, i) => (i === d.corner ? { x, y } : p)) as Quad;
    patch(page.id, { quad });
    drawLoupe({ x, y });
  };
  const onCornerUp = () => { drag.current = null; setDragging(null); };

  const exportAll = async () => {
    setBusy({ done: 0, total: pages.length });
    try {
      const stem = replaceExtension(pages[0]!.file.name, '').replace(/\.$/, '') || 'scan';
      const rendered: { blob: Blob; w: number; h: number; png: boolean }[] = [];
      for (const p of pages) {
        await new Promise((r) => setTimeout(r)); // let the progress paint
        const { px, k } = pixelsOf(p.img, Math.max(p.img.width, p.img.height));
        const c = render(px, k, p.quad, p.rot, filter, shape, 3200);
        const png = out === 'png' || (out === 'pdf' && filter === 'bw'); // B&W stays crisp and small as PNG
        const blob = await encodeBitmap(await createImageBitmap(c), { format: png ? 'png' : 'jpeg', quality: 0.85 });
        rendered.push({ blob, w: c.width, h: c.height, png });
        setBusy((b) => b && { ...b, done: b.done + 1 });
      }
      if (out === 'pdf') {
        const list: PdfPage[] = await Promise.all(rendered.map(async (r) => ({ bytes: new Uint8Array(await r.blob.arrayBuffer()), kind: r.png ? 'png' as const : 'jpg' as const, width: r.w, height: r.h })));
        const bytes = await buildPdf(list, { size: pdfSize, orientation: 'auto', marginMm: 0 }, stem);
        saveBlob(new Blob([bytes as BlobPart], { type: 'application/pdf' }), `${stem}-scan.pdf`);
      } else {
        const ext = out === 'png' ? 'png' : 'jpg';
        const files = rendered.map((r, i) => ({ name: rendered.length > 1 ? `${stem}-scan-${i + 1}.${ext}` : `${stem}-scan.${ext}`, blob: r.blob }));
        if (files.length === 1) saveBlob(files[0]!.blob, files[0]!.name);
        else saveBlob(makeZip(await Promise.all(files.map(async (f) => ({ name: f.name, data: new Uint8Array(await f.blob.arrayBuffer()) })))), `${stem}-scan.zip`);
      }
    } catch (e) { console.error(e); }
    finally { setBusy(null); }
  };

  if (!pages.length) {
    return reading ? <div className="drop checker"><span className="reading"><Loader2 className="spin" size={18} />{ui.scDetecting}</span></div>
      : <Dropzone onFiles={(f) => void add(f)} ui={ui} />;
  }

  const W = page!.img.width, H = page!.img.height;
  const pct = (v: number, t: number) => `${(v / t) * 100}%`;
  const poly = page!.quad.map((p) => `${p.x},${p.y}`).join(' ');
  const loupeLeft = dragging !== null && page!.quad[dragging]!.x < W / 2;

  return (
    <div className="work img-first">
      <div className="col">
        <div className="stagebar">
          <span className="dim">{ui.scPage.replace('{i}', String(sel + 1)).replace('{n}', String(pages.length))}</span>
          <span className="sp" />
          <button type="button" className="iconbtn" title={ui.rotateLeft} aria-label={ui.rotateLeft} onClick={() => patch(page!.id, { rot: rotate(page!.rot, -90) })}><RotateCcw size={18} /></button>
          <button type="button" className="iconbtn" title={ui.rotateRight} aria-label={ui.rotateRight} onClick={() => patch(page!.id, { rot: rotate(page!.rot, 90) })}><RotateCw size={18} /></button>
          <button type="button" className="iconbtn" title={ui.scDetect} aria-label={ui.scDetect} onClick={() => patch(page!.id, { quad: detect(page!.img) })}><ScanLine size={18} /></button>
          <button type="button" className="iconbtn" title={ui.scFull} aria-label={ui.scFull} onClick={() => patch(page!.id, { quad: insetQuad(W, H, 0) })}><Maximize size={18} /></button>
        </div>
        <div className="sc-pair">
          <div className="stagewrap checker">
            <div className="stage sc-stage">
              <img src={page!.url} alt={page!.file.name} draggable={false} className="sc-img" />
              <svg className="sc-svg" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
                <path d={`M0 0H${W}V${H}H0Z M${poly.replace(/ /g, ' L')}Z`} fillRule="evenodd" className="sc-shade" />
                <polygon points={poly} className="sc-edge" vectorEffect="non-scaling-stroke" />
              </svg>
              {page!.quad.map((p, i) => (
                <b key={i} className={`sc-hd${dragging === i ? ' on' : ''}`} style={{ left: pct(p.x, W), top: pct(p.y, H) }} role="slider" aria-label={`${ui.scCorner} ${i + 1}`}
                  aria-valuetext={`${Math.round(p.x)}, ${Math.round(p.y)}`} tabIndex={0}
                  onPointerDown={onCornerDown(i)} onPointerMove={onCornerMove} onPointerUp={onCornerUp} onPointerCancel={onCornerUp}
                  onKeyDown={(e) => {
                    const step = (e.shiftKey ? 0.02 : 0.004) * Math.max(W, H);
                    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
                    if (!d) return;
                    e.preventDefault();
                    patch(page!.id, { quad: page!.quad.map((c, k) => (k === i ? { x: Math.min(W, Math.max(0, c.x + d[0]!)), y: Math.min(H, Math.max(0, c.y + d[1]!)) } : c)) as Quad });
                  }} />
              ))}
              <canvas ref={loupe} width={LOUPE} height={LOUPE} className={`sc-loupe${loupeLeft ? ' right' : ''}`} hidden={dragging === null} />
            </div>
          </div>
          <div className="stagewrap sc-result">
            <canvas ref={preview} aria-label={ui.preview} />
          </div>
        </div>
        <p className="hint sc-tip">{ui.scHint}</p>
        <ul className="tiles sc-tiles" aria-label={ui.dragHint}>
          {pages.map((p, i) => (
            <li key={p.id} {...tileProps(i)} className={`thumbtile${tileClass(i)}${i === sel ? ' sel' : ''}`} title={p.file.name} onClick={() => setSel(i)}>
              <div className="tt-img" role="button" tabIndex={0} aria-label={ui.scPage.replace('{i}', String(i + 1)).replace('{n}', String(pages.length))} aria-current={i === sel}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSel(i); } }}>{p.thumb && <img src={p.thumb} alt="" draggable={false} />}</div>
              <span className="tt-n">{i + 1}</span>
              <div className="tt-act">
                <button type="button" className="iconbtn" aria-label={ui.moveEarlier} title={ui.moveEarlier} disabled={i === 0} onClick={(e) => { e.stopPropagation(); move(i, i - 1); }}><ChevronLeft size={15} /></button>
                <button type="button" className="iconbtn" aria-label={ui.remove} title={ui.remove} onClick={(e) => { e.stopPropagation(); remove(p.id); setSel((s) => Math.max(0, Math.min(s, pages.length - 2))); }}><X size={15} /></button>
                <button type="button" className="iconbtn" aria-label={ui.moveLater} title={ui.moveLater} disabled={i === pages.length - 1} onClick={(e) => { e.stopPropagation(); move(i, i + 1); }}><ChevronRight size={15} /></button>
              </div>
            </li>
          ))}
          <li className="thumbtile add">
            {reading ? <div className="drop compact"><Loader2 className="spin" size={18} /></div> : <Dropzone onFiles={(f) => void add(f)} ui={ui} compact label={ui.scAddPage} />}
          </li>
        </ul>
      </div>

      <aside className="panel" aria-label={ui.settings}>
        <h2><SlidersHorizontal size={17} />{ui.settings}</h2>
        <div className="field">
          <span className="lbl" id="sf">{ui.scFilter}</span>
          <div className="seg grid2" role="radiogroup" aria-labelledby="sf">
            {FILTERS.map((f) => <button key={f} type="button" role="radio" aria-checked={filter === f} onClick={() => setFilter(f)}>{ui[`sc_${f}`]}</button>)}
          </div>
        </div>
        <div className="field">
          <span className="lbl" id="ss">{ui.scShape}</span>
          <div className="seg" role="radiogroup" aria-labelledby="ss">
            <button type="button" role="radio" aria-checked={shape === 'auto'} onClick={() => setShape('auto')}>{ui.scShapeAuto}</button>
            <button type="button" role="radio" aria-checked={shape === 'a4'} onClick={() => setShape('a4')}>A4</button>
          </div>
        </div>
        <div className="field">
          <span className="lbl" id="so">{ui.format}</span>
          <div className="seg" role="radiogroup" aria-labelledby="so">
            {([['pdf', 'PDF'], ['jpeg', 'JPG'], ['png', 'PNG']] as [Out, string][]).map(([f, l]) => <button key={f} type="button" role="radio" aria-checked={out === f} onClick={() => setOut(f)}>{l}</button>)}
          </div>
        </div>
        {out === 'pdf' && (
          <div className="field">
            <span className="lbl" id="sp">{ui.pageSize}</span>
            <div className="seg" role="radiogroup" aria-labelledby="sp">
              <button type="button" role="radio" aria-checked={pdfSize === 'a4'} onClick={() => setPdfSize('a4')}>A4</button>
              <button type="button" role="radio" aria-checked={pdfSize === 'fit'} onClick={() => setPdfSize('fit')}>{ui.pageFit}</button>
            </div>
          </div>
        )}
        <button className="btn primary wide" disabled={!!busy} onClick={() => void exportAll()}>
          {busy ? <><Loader2 className="spin" size={18} />{ui.processing} {busy.done}/{busy.total}</>
            : <><Download size={17} />{out === 'pdf' ? ui.scDownloadPdf.replace('{n}', String(pages.length)) : ui.scDownloadImages.replace('{n}', String(pages.length))}</>}
        </button>
        <p className="priv"><ShieldCheck size={16} />{ui.privacyNote}</p>
      </aside>
    </div>
  );
}
