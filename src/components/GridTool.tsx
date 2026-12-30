import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Loader2, Scissors, Share2, ShieldCheck, SlidersHorizontal } from 'lucide-react';
import {
  cropToCanvas, dragRect, encodeBitmap, fitAspectRect, fullRect, gridCells, IDENTITY, loadImage, makeZip, nudgeRect, orientToCanvas, pageCells, replaceExtension,
  type Handle, type LoadedImage, type StillFormat, type Rect,
} from '@core';
import Dropzone from './Dropzone';
import { saveBlob } from '../lib/download';
import { useEngine } from '../lib/useEngine';
import type { Dict } from '../i18n';

type Fmt = Exclude<StillFormat, 'avif'>;
type Mode = 'grid' | 'pages';
const FORMATS: [Fmt, string][] = [['jpeg', 'JPG'], ['png', 'PNG'], ['webp', 'WebP']];
const PRESETS: [number, number][] = [[3, 3], [2, 2], [1, 3], [3, 1], [2, 3], [3, 2]]; // rows × cols
const PAGE_RATIOS: [string, number][] = [['3:4', 3 / 4], ['9:16', 9 / 16], ['4:5', 4 / 5], ['1:1', 1]];
const HANDLES: Exclude<Handle, 'move'>[] = ['nw', 'ne', 'se', 'sw'];
const ext = (f: Fmt) => (f === 'jpeg' ? 'jpg' : f);
interface Tile { blob: Blob; url: string; name: string }

function GridIcon({ rows, cols }: { rows: number; cols: number }) {
  return (
    <span className="gd-ico" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)`, aspectRatio: `${cols} / ${rows}` }} aria-hidden>
      {Array.from({ length: rows * cols }, (_, i) => <i key={i} />)}
    </span>
  );
}

export default function GridTool({ ui }: { ui: Dict['ui'] }) {
  const [file, setFile] = useState<File | null>(null);
  const [img, setImg] = useState<LoadedImage | null>(null);
  const [mode, setMode] = useState<Mode>('grid');
  const [rows, setRows] = useState(3);
  const [cols, setCols] = useState(3);
  const [square, setSquare] = useState(true);
  const [area, setArea] = useState<Rect | null>(null);
  const [pageRatio, setPageRatio] = useState(PAGE_RATIOS[0]![1]);
  const [format, setFormat] = useState<Fmt>('jpeg');
  const [quality, setQuality] = useState(92);
  const [tiles, setTiles] = useState<Tile[] | null>(null);
  const [busy, setBusy] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const drag = useRef<{ handle: Handle; start: Rect; x: number; y: number; scale: number } | null>(null);
  useEngine(format);

  const base = useMemo(() => (img ? orientToCanvas(img, IDENTITY) : null), [img]);
  const W = base?.width ?? 0, H = base?.height ?? 0;
  const aspect = mode === 'grid' && square ? cols / rows : null;

  useEffect(() => {
    if (!base || !host.current) return;
    base.style.cssText = 'display:block;max-width:100%;max-height:min(62vh,560px);width:auto;height:auto;border-radius:2px;';
    host.current.replaceChildren(base);
  }, [base]);
  useEffect(() => () => img?.close(), [img]);

  // Square cells: the cut area keeps the grid's aspect; otherwise the whole image is cut.
  useEffect(() => {
    if (!base) return;
    setArea((cur) => (aspect ? fitAspectRect(W, H, aspect, cur ?? undefined) : fullRect(W, H)));
  }, [base, aspect]); // eslint-disable-line

  const cells = useMemo(() => {
    if (!base || !area) return [];
    if (mode === 'pages') return pageCells(W, H, pageRatio);
    if (!aspect) return gridCells(area, rows, cols);
    // Square pieces: whole-pixel cell size so every piece is exactly the same square.
    const side = Math.max(1, Math.floor(Math.min(area.w / cols, area.h / rows)));
    return gridCells({ x: Math.round(area.x), y: Math.round(area.y), w: side * cols, h: side * rows }, rows, cols);
  }, [base, area, mode, rows, cols, pageRatio, W, H, aspect]);

  // Results go stale when anything that shapes them changes.
  useEffect(() => { setTiles((t) => { t?.forEach((x) => URL.revokeObjectURL(x.url)); return null; }); }, [cells, format, quality, img]);

  const pick = async (files: File[]) => {
    const f = files[0]!;
    setImg(await loadImage(f));
    setFile(f);
    setArea(null);
    setFormat(f.type === 'image/png' ? 'png' : f.type === 'image/webp' ? 'webp' : 'jpeg');
  };

  const setGrid = (r: number, c: number) => { setRows(Math.min(10, Math.max(1, r || 1))); setCols(Math.min(10, Math.max(1, c || 1))); };

  const onDown = (handle: Handle) => (e: React.PointerEvent) => {
    if (!area || !base || !aspect) return;
    e.preventDefault(); e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { handle, start: area, x: e.clientX, y: e.clientY, scale: base.width / base.getBoundingClientRect().width };
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (d) setArea(dragRect(d.start, d.handle, (e.clientX - d.x) * d.scale, (e.clientY - d.y) * d.scale, W, H, aspect, 16));
  };
  const onUp = () => { drag.current = null; };
  const onKey = (e: React.KeyboardEvent) => {
    const next = area && aspect && nudgeRect(area, e.key, e.shiftKey, W, H, aspect, 16);
    if (!next) return;
    e.preventDefault();
    setArea(next);
  };

  const cut = async () => {
    if (!base || !file || !cells.length) return;
    setBusy(true);
    try {
      const out: Tile[] = [];
      for (const [i, c] of cells.entries()) {
        const bmp = await createImageBitmap(cropToCanvas(base, c));
        const blob = await encodeBitmap(bmp, { format, quality: quality / 100, background: format === 'jpeg' ? '#ffffff' : undefined });
        out.push({ blob, url: URL.createObjectURL(blob), name: replaceExtension(file.name, `${i + 1}.${ext(format)}`) });
      }
      setTiles(out);
    } catch (e) { console.error(e); }
    finally { setBusy(false); }
  };

  const files = () => tiles!.map((t) => new File([t.blob], t.name, { type: t.blob.type }));
  const canShare = typeof navigator !== 'undefined' && !!tiles && !!navigator.canShare?.({ files: files() });
  const share = async () => { try { await navigator.share({ files: files() }); } catch { /* cancelled */ } };
  const zip = async () => {
    const list = await Promise.all(tiles!.map(async (t) => ({ name: t.name, data: new Uint8Array(await t.blob.arrayBuffer()) })));
    saveBlob(makeZip(list), replaceExtension(file!.name, 'zip').replace(/\.zip$/, '-grid.zip'));
  };

  if (!file || !img) return <Dropzone onFiles={pick} ui={ui} multiple={false} />;
  const pct = (v: number, t: number) => `${(v / t) * 100}%`;
  const a = mode === 'grid' ? area : fullRect(W, H);

  return (
    <div className="work img-first">
      <div className="col">
        <div className="stagebar">
          <span className="dim">{ui.gdCount.replace('{n}', String(cells.length))}</span>
          <span className="sp" />
          <span className="dim">{cells[0] ? `${cells[0].w}×${cells[0].h}` : ''}</span>
        </div>
        <div className="stagewrap checker">
          <div className="stage">
            <div ref={host} />
            {a && (
              <div className={aspect ? 'shade' : 'gd-lines'}>
                <div className={aspect ? 'cropbox gd-box' : 'gd-box'} {...(aspect ? { tabIndex: 0, role: 'application', 'aria-label': ui.cropKeys, onKeyDown: onKey } : {})} onPointerDown={aspect ? onDown('move') : undefined} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
                  style={{ left: pct(a.x, W), top: pct(a.y, H), width: pct(a.w, W), height: pct(a.h, H) }}>
                  {cells.map((c, i) => (
                    <span key={i} className="gd-cell" style={{ left: pct(c.x - a.x, a.w), top: pct(c.y - a.y, a.h), width: pct(c.w, a.w), height: pct(c.h, a.h) }}><em>{i + 1}</em></span>
                  ))}
                  {aspect && HANDLES.map((h) => <b key={h} className={`hd hd-${h}`} onPointerDown={onDown(h)} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} />)}
                </div>
              </div>
            )}
          </div>
        </div>
        {tiles && (
          <div className="gd-tiles" style={{ gridTemplateColumns: `repeat(${mode === 'grid' ? cols : Math.min(4, tiles.length)}, minmax(0, 1fr))` }}>
            {tiles.map((t, i) => (
              <button key={t.url} type="button" className="gd-tile checker" title={`${ui.download} ${t.name}`} onClick={() => saveBlob(t.blob, t.name)}>
                <img src={t.url} alt={`${i + 1}`} /><em>{i + 1}</em>
              </button>
            ))}
          </div>
        )}
        {tiles && <p className="hint gd-tip">{ui.gdSaveHint}</p>}
        <Dropzone onFiles={pick} ui={ui} multiple={false} compact label={ui.changeImage} />
      </div>

      <aside className="panel" aria-label={ui.settings}>
        <h2><SlidersHorizontal size={17} />{ui.settings}</h2>
        <div className="field">
          <span className="lbl" id="gm">{ui.mode}</span>
          <div className="seg" role="radiogroup" aria-labelledby="gm">
            <button type="button" role="radio" aria-checked={mode === 'grid'} onClick={() => setMode('grid')}>{ui.gdGrid}</button>
            <button type="button" role="radio" aria-checked={mode === 'pages'} onClick={() => setMode('pages')}>{ui.gdPages}</button>
          </div>
        </div>
        {mode === 'grid' ? <>
          <div className="field">
            <span className="lbl" id="gl">{ui.layout}</span>
            <div className="seg grid3 gd-presets" role="radiogroup" aria-labelledby="gl">
              {PRESETS.map(([r, c]) => (
                <button key={`${r}x${c}`} type="button" role="radio" aria-checked={rows === r && cols === c} aria-label={`${c}×${r}`} title={`${c}×${r}`} onClick={() => setGrid(r, c)}>
                  <GridIcon rows={r} cols={c} />
                </button>
              ))}
            </div>
            <div className="num">
              <label>{ui.columns}<input type="number" min={1} max={10} value={cols} onChange={(e) => setGrid(rows, +e.target.value)} /></label>
              <label>{ui.gdRows}<input type="number" min={1} max={10} value={rows} onChange={(e) => setGrid(+e.target.value, cols)} /></label>
            </div>
          </div>
          <label className="check"><input type="checkbox" checked={square} onChange={(e) => setSquare(e.target.checked)} />{ui.gdSquare}</label>
          {square && <p className="hint">{ui.gdSquareHint}</p>}
        </> : (
          <div className="field">
            <span className="lbl" id="gp">{ui.gdPageRatio}</span>
            <div className="seg" role="radiogroup" aria-labelledby="gp">
              {PAGE_RATIOS.map(([l, v]) => <button key={l} type="button" role="radio" aria-checked={pageRatio === v} onClick={() => setPageRatio(v)}>{l}</button>)}
            </div>
            <p className="hint">{ui.gdPagesHint}</p>
          </div>
        )}
        <div className="field">
          <span className="lbl" id="gf">{ui.format}</span>
          <div className="seg" role="radiogroup" aria-labelledby="gf">
            {FORMATS.map(([f, l]) => <button key={f} type="button" role="radio" aria-checked={format === f} onClick={() => setFormat(f)}>{l}</button>)}
          </div>
        </div>
        {format !== 'png' && (
          <div className="field">
            <label htmlFor="gq">{ui.quality}<output>{quality}</output></label>
            <input id="gq" type="range" min={1} max={100} value={quality} onChange={(e) => setQuality(+e.target.value)} />
          </div>
        )}
        {W * H < img.width * img.height && <p className="engine">{ui.scaledDown}</p>}
        {!tiles ? (
          <button className="btn primary wide" disabled={busy || !cells.length} onClick={() => void cut()}>
            {busy ? <><Loader2 className="spin" size={18} />{ui.processing}</> : <><Scissors size={17} />{ui.gdCut.replace('{n}', String(cells.length))}</>}
          </button>
        ) : <>
          {canShare && <button className="btn primary wide" onClick={() => void share()}><Share2 size={17} />{ui.gdShare}</button>}
          <button className={`btn wide${canShare ? '' : ' primary'}`} onClick={() => void zip()}><Download size={17} />{ui.gdZip.replace('{n}', String(tiles.length))}</button>
        </>}
        <p className="priv"><ShieldCheck size={16} />{ui.privacyNote}</p>
      </aside>
    </div>
  );
}
