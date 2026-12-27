import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle, Camera as CameraIcon, CloudDownload, Download, Grid3x3, Lightbulb, Loader2, Minus, Plus, RefreshCw, RotateCcw, ShieldCheck, SlidersHorizontal,
} from 'lucide-react';
import {
  adjustCrop, checkIdPhoto, detectFace, encodeBitmap, findHead, fitJpegBytes, pxToMm, frameHead, headFromFace, ID_SPECS, layoutSheet, MATTING_MODELS, Matter, mmToPx, prepareSource, setJpegDpi, SHEETS, specPixels, turnPoint,
  type CropRect, type HeadBox, type IdSpec, type IdSpecId, type Pt, type SheetId,
} from '@core';
import Camera from './Camera';
import Dropzone from './Dropzone';
import IdChecks from './IdChecks';
import { useAnnounce } from '../lib/announce';
import { saveBlob } from '../lib/download';
import { merged, oneOf, usePersisted } from '../lib/usePersisted';
import type { Dict } from '../i18n';

type Phase = 'loading' | 'working' | 'done' | 'error';
const BGS: [string, keyof Dict['ui']][] = [['#ffffff', 'white'], ['#438edb', 'bgBlue'], ['#d9001b', 'bgRed']];
const CUSTOM = 'custom' as const;
const MASK_W = 256; // analysis width for the matte
const mb = (n: number) => (n / 1048576).toFixed(n > 10485760 ? 0 : 1);

/** Draw the cut-out person, turned by `angle` degrees, on a solid background, cropped to `r` (straightened source px), into a w×h canvas. */
function compose(cut: ImageBitmap, angle: number, r: CropRect, w: number, h: number, bg: string, canvas = document.createElement('canvas')) {
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
  ctx.imageSmoothingQuality = 'high';
  ctx.setTransform(w / r.width, 0, 0, h / r.height, (-r.x * w) / r.width, (-r.y * h) / r.height);
  ctx.translate(cut.width / 2, cut.height / 2); ctx.rotate((angle * Math.PI) / 180); ctx.translate(-cut.width / 2, -cut.height / 2);
  ctx.drawImage(cut, 0, 0);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  return canvas;
}

async function jpegBytes(canvas: HTMLCanvasElement, quality: number) {
  const blob = await encodeBitmap(await createImageBitmap(canvas), { format: 'jpeg', quality });
  return setJpegDpi(new Uint8Array(await blob.arrayBuffer()), 300);
}
const jpegBlob = (b: Uint8Array) => new Blob([b as BlobPart], { type: 'image/jpeg' });
const toJpeg = async (canvas: HTMLCanvasElement) => jpegBlob(await jpegBytes(canvas, 0.95));
const KB = 1024;

const MEDIAPIPE_WASM = import.meta.env.PUBLIC_MEDIAPIPE_WASM as string;
const FACE_MODEL = '/models/face_landmarker-v1.task';
/** First-use download: portrait matting model + face landmarks (model 3.7 MB, runtime 15 MB). */
const FIRST_USE_MB = MATTING_MODELS.portrait.sizeMB + 19;

type FaceResult = Awaited<ReturnType<typeof detectFace>>;

interface Found { face: FaceResult | 'failed'; srcW: number }
/** Steepest tilt the slider corrects, in degrees. */
const MAX_TURN = 30;

/** Face landmarks on the original photo (with its width); null if none, 'failed' if the detector couldn't load. */
async function findFace(src: Blob): Promise<Found> {
  const bmp = await createImageBitmap(src);
  const srcW = bmp.width;
  try { return { face: await detectFace(bmp, MEDIAPIPE_WASM, FACE_MODEL), srcW }; }
  catch (e) { console.warn('Face landmarks unavailable, using the silhouette only', e); return { face: 'failed', srcW }; }
  finally { bmp.close(); }
}

/** The cut-out at analysis size, as an alpha lookup, turned by `angle` on a canvas large enough for it. */
function readMatte(cut: ImageBitmap, angle: number) {
  const k = MASK_W / cut.width, a = (Math.abs(angle) * Math.PI) / 180;
  const w = Math.round((cut.width * Math.cos(a) + cut.height * Math.sin(a)) * k), h = Math.round((cut.width * Math.sin(a) + cut.height * Math.cos(a)) * k);
  const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!;
  ctx.translate(w / 2, h / 2); ctx.rotate((angle * Math.PI) / 180);
  ctx.drawImage(cut, (-cut.width * k) / 2, (-cut.height * k) / 2, cut.width * k, cut.height * k);
  const data = ctx.getImageData(0, 0, w, h).data;
  // Matte pixels ↔ straightened cut-out pixels (both turn around their centre).
  const x0 = cut.width / 2 - w / 2 / k, y0 = cut.height / 2 - h / 2 / k;
  return { k, w, h, x0, y0, alpha: (x: number, y: number) => data[(y * w + x) * 4 + 3]! };
}

/** Points along the picture's edges where the person is cut off, in cut-out pixels. */
function findCuts(cut: ImageBitmap): Pt[] {
  const { k, w, h, alpha } = readMatte(cut, 0), out: Pt[] = [];
  for (let x = 0; x < w; x++) {
    if (alpha(x, 1) >= 128) out.push({ x: x / k, y: 0 });
    if (alpha(x, h - 2) >= 128) out.push({ x: x / k, y: cut.height });
  }
  for (let y = 0; y < h; y++) {
    if (alpha(1, y) >= 128) out.push({ x: 0, y: y / k });
    if (alpha(w - 2, y) >= 128) out.push({ x: cut.width, y: y / k });
  }
  return out;
}

/** Head box in straightened cut-out pixels: chin/eyes from the face when found, crown (and fallback) from the matte. */
function locateHead(cut: ImageBitmap, { face, srcW }: Found, angle: number): HeadBox | null {
  const { k, w, h, x0, y0, alpha } = readMatte(cut, angle);
  let head: HeadBox | null;
  if (face && face !== 'failed') {
    const f = cut.width / srcW, centre = { x: cut.width / 2, y: cut.height / 2 }; // face points are in source-photo pixels
    const s = (p: Pt): Pt => { const q = turnPoint({ x: p.x * f, y: p.y * f }, centre, angle); return { x: (q.x - x0) * k, y: (q.y - y0) * k }; };
    const fp = face.face;
    head = headFromFace({ forehead: s(fp.forehead), chin: s(fp.chin), left: s(fp.left), right: s(fp.right), eyeL: s(fp.eyeL), eyeR: s(fp.eyeR) }, alpha, w, h);
  } else {
    head = findHead(alpha, w, h);
  }
  return head && { ...head, top: head.top / k + y0, chin: head.chin / k + y0, cx: head.cx / k + x0, width: head.width / k, eyes: head.eyes === undefined ? undefined : head.eyes / k + y0 };
}

export default function IdPhotoTool({ ui }: { ui: Dict['ui'] }) {
  const [camera, setCamera] = useState(false);
  const [source, setSource] = useState<File | null>(null);
  const [phase, setPhase] = useState<Phase>('working');
  useAnnounce(!!source && (phase === 'loading' || phase === 'working'), ui.processing, source && phase === 'done' ? ui.srDone : '');
  const [prog, setProg] = useState({ loaded: 0, total: 0 });
  const [cut, setCut] = useState<ImageBitmap | null>(null);
  const [found, setFound] = useState<Found | null>(null);
  /** Straightening: degrees the picture is turned, clockwise. */
  const [angle, setAngle] = useState(0);
  const [faceInfo, setFaceInfo] = useState<'ok' | 'none' | 'many' | 'failed'>('ok');
  // The size, background, limits and print sheet are remembered (the photo is not).
  const [specId, setSpecId] = usePersisted<IdSpecId | typeof CUSTOM>('idphoto.spec', 'cn-1in', oneOf<IdSpecId | typeof CUSTOM>([...ID_SPECS.map((s) => s.id), CUSTOM]));
  const [custom, setCustom] = usePersisted('idphoto.customMm', { widthMm: 30, heightMm: 40 }, merged({ widthMm: 30, heightMm: 40 }));
  const [customPx, setCustomPx] = usePersisted('idphoto.customPx', { width: 358, height: 441 }, merged({ width: 358, height: 441 }));
  const [customUnit, setCustomUnit] = usePersisted<'mm' | 'px'>('idphoto.customUnit', 'mm', oneOf<'mm' | 'px'>(['mm', 'px']));
  /** File size limits for the single photo, in KB (empty = none). */
  const [kb, setKb] = usePersisted('idphoto.kb', { min: '', max: '' }, merged({ min: '', max: '' }));
  const [result, setResult] = useState<{ kb: number; q: number; fit: 'ok' | 'small' | 'big' } | null>(null);
  const [bg, setBg] = usePersisted('idphoto.bg', '#438edb', (v) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : undefined));
  const [adj, setAdj] = useState({ zoom: 1, dx: 0, dy: 0 });
  const [guides, setGuides] = useState(true);
  const [sheetId, setSheetId] = usePersisted<SheetId>('idphoto.sheet', '6in', oneOf<SheetId>(['6in', 'a4']));
  const [busy, setBusy] = useState<'' | 'photo' | 'sheet'>('');
  const matter = useRef<Matter | null>(null);
  const modelReady = useRef(false);
  const token = useRef(0);
  const preview = useRef<HTMLCanvasElement>(null);
  const sheetPreview = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; y: number; dx: number; dy: number; k: number } | null>(null);

  // The cut-out bitmap is closed only when it is replaced. Effect cleanups also run on Fast Refresh
  // (and StrictMode) while the state still holds the bitmap, so an unmounted one is left to GC.
  const owned = useRef<ImageBitmap | null>(null);
  const replaceCut = (bmp: ImageBitmap | null) => { if (owned.current && owned.current !== bmp) owned.current.close(); owned.current = bmp; setCut(bmp); };
  useEffect(() => () => { matter.current?.dispose(); matter.current = null; modelReady.current = false; }, []);

  const customMm = customUnit === 'px' ? { widthMm: pxToMm(customPx.width), heightMm: pxToMm(customPx.height) } : custom;
  const spec: IdSpec = specId === CUSTOM ? { id: 'cn-1in', group: 'cn', ...customMm, head: 0.6, top: 0.1 } : ID_SPECS.find((s) => s.id === specId)!;
  const kbMin = Math.max(0, +kb.min || 0), kbMax = Math.max(0, +kb.max || 0);
  // A new photo, framing, size or limit makes the last export's size stale.
  useEffect(() => setResult(null), [cut, angle, specId, customUnit, custom, customPx, kb.min, kb.max, bg]);
  const px = specPixels(spec);
  const head = useMemo(() => (cut && found ? locateHead(cut, found, angle) : null), [cut, found, angle]);
  const cuts = useMemo(() => (cut ? findCuts(cut) : []), [cut]);
  const base = useMemo<CropRect | null>(() => {
    if (!cut) return null;
    if (head) return frameHead(head, spec);
    // No person found: start from the largest centred crop and let the user adjust.
    const aspect = spec.widthMm / spec.heightMm;
    const width = Math.min(cut.width, cut.height * aspect), height = width / aspect;
    return { x: (cut.width - width) / 2, y: (cut.height - height) / 2, width, height };
  }, [cut, head, spec.widthMm, spec.heightMm, spec.head, spec.top]); // eslint-disable-line
  const rect = base && adjustCrop(base, adj.zoom, adj.dx, adj.dy);
  const sheet = useMemo(() => {
    const s = SHEETS[sheetId];
    return layoutSheet(px, { width: mmToPx(s.widthMm), height: mmToPx(s.heightMm) }, mmToPx(2), mmToPx(3));
  }, [sheetId, px.width, px.height]); // eslint-disable-line

  const process = async (f: File) => {
    const t = ++token.current;
    matter.current ??= new Matter();
    replaceCut(null); setFound(null); setAngle(0); setAdj({ zoom: 1, dx: 0, dy: 0 });
    try {
      if (!modelReady.current) {
        setPhase('loading'); setProg({ loaded: 0, total: 0 });
        await matter.current.load('portrait', (loaded, total) => t === token.current && setProg({ loaded, total }));
        modelReady.current = true;
      }
      if (t !== token.current) return;
      setPhase('working');
      const src = await prepareSource(f);
      // Matting runs in its worker while the face landmarks run here.
      const [png, { face, srcW }] = await Promise.all([matter.current.remove(src), findFace(src)]);
      const bmp = await createImageBitmap(png);
      if (t !== token.current) { bmp.close(); return; }
      setFaceInfo(face === 'failed' ? 'failed' : !face ? 'none' : face.count > 1 ? 'many' : 'ok');
      replaceCut(bmp); setFound({ face, srcW }); setPhase('done');
    } catch (e) {
      console.error(e);
      if (t === token.current) setPhase('error');
    }
  };
  const take = (f: File) => { setCamera(false); setSource(f); void process(f); };
  const reset = () => { token.current++; setSource(null); replaceCut(null); setFound(null); };

  const chooseSpec = (id: IdSpecId | typeof CUSTOM) => {
    setSpecId(id);
    setAdj({ zoom: 1, dx: 0, dy: 0 });
    const s = ID_SPECS.find((x) => x.id === id);
    if (s?.bg) setBg(s.bg);
    // Online presets bring their size limits; leaving them clears the limits they set.
    if (s?.kb) setKb({ min: s.kb.min ? String(s.kb.min) : '', max: String(s.kb.max) });
    else if (ID_SPECS.find((x) => x.id === specId)?.kb) setKb({ min: '', max: '' });
  };

  // Live preview (CSS size × devicePixelRatio, capped at the real output size).
  useEffect(() => {
    const c = preview.current;
    if (!c || !cut || !rect) return;
    const cssH = Math.min(440, window.innerHeight * 0.55), cssW = cssH * (px.width / px.height);
    const k = Math.min(devicePixelRatio || 1, 2);
    compose(cut, angle, rect, Math.round(Math.min(px.width * 2, cssW * k)), Math.round(Math.min(px.height * 2, cssH * k)), bg, c);
    c.style.width = `${cssW}px`;
  });

  useEffect(() => {
    const c = sheetPreview.current;
    if (!c || !cut || !rect) return;
    const k = 360 / Math.max(sheet.width, sheet.height);
    c.width = Math.round(sheet.width * k); c.height = Math.round(sheet.height * k);
    const one = compose(cut, angle, rect, Math.round(px.width * k), Math.round(px.height * k), bg);
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    for (const s of sheet.slots) ctx.drawImage(one, Math.round(s.x * k), Math.round(s.y * k));
  });

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!rect) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, dx: adj.dx, dy: adj.dy, k: rect.width / e.currentTarget.clientWidth };
  };
  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    if (!d) return;
    setAdj((a) => ({ ...a, dx: d.dx - (e.clientX - d.x) * d.k, dy: d.dy - (e.clientY - d.y) * d.k }));
  };
  const nudge = (e: React.KeyboardEvent) => {
    if (!rect) return;
    const step = rect.width * (e.shiftKey ? 0.05 : 0.01);
    const m: Record<string, [number, number]> = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    const v = m[e.key];
    if (v) { e.preventDefault(); setAdj((a) => ({ ...a, dx: a.dx + v[0], dy: a.dy + v[1] })); }
    else if (e.key === '+' || e.key === '=') setAdj((a) => ({ ...a, zoom: Math.min(2.5, a.zoom * 1.03) }));
    else if (e.key === '-') setAdj((a) => ({ ...a, zoom: Math.max(0.5, a.zoom / 1.03) }));
  };

  const byPx = spec.group === 'web' || (specId === CUSTOM && customUnit === 'px');
  const sizeText = byPx ? `${px.width}x${px.height}px` : spec.widthMm === 50.8 && spec.heightMm === 50.8 ? '2x2in' : `${spec.widthMm}x${spec.heightMm}mm`;
  const name = `id-photo-${sizeText}`;
  const moved = adj.zoom !== 1 || adj.dx !== 0 || adj.dy !== 0;
  // Without a face, the chin is a guess from the silhouette: too rough to judge the photo by.
  const seen = found?.face && found.face !== 'failed' ? found.face.state : undefined;
  const face = seen && { ...seen, roll: seen.roll + angle };
  const centre = { x: (cut?.width ?? 0) / 2, y: (cut?.height ?? 0) / 2 };
  const checks = cut && rect && head && face
    ? checkIdPhoto({ spec, rect, head, face, cuts: cuts.map((p) => turnPoint(p, centre, angle)), outHeight: px.height, bg })
    : null;
  const straighten = () => seen && setAngle(Math.max(-MAX_TURN, Math.min(MAX_TURN, Math.round(-seen.roll * 2) / 2)));
  const downloadPhoto = async () => {
    if (!cut || !rect) return;
    setBusy('photo');
    try {
      const c = compose(cut, angle, rect, px.width, px.height, bg);
      const r = kbMax > 0
        ? await fitJpegBytes((q) => jpegBytes(c, q), { minBytes: Math.min(kbMin, kbMax) * KB, maxBytes: kbMax * KB })
        : { data: await jpegBytes(c, 0.95), quality: 0.95, fit: 'ok' as const };
      // Only the minimum can be missed by a file worth giving (bigger than asked is useless).
      setResult({ kb: r.data.byteLength / KB, q: Math.round(r.quality * 100), fit: r.fit });
      if (r.fit !== 'big') saveBlob(jpegBlob(r.data), `${name}.jpg`);
    } catch (e) { console.error(e); } finally { setBusy(''); }
  };
  const downloadSheet = async () => {
    if (!cut || !rect) return;
    setBusy('sheet');
    try {
      const one = compose(cut, angle, rect, px.width, px.height, bg);
      const c = document.createElement('canvas');
      c.width = sheet.width; c.height = sheet.height;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      ctx.strokeStyle = '#c8c8c8'; ctx.lineWidth = 2;
      for (const s of sheet.slots) { ctx.drawImage(one, s.x, s.y); ctx.strokeRect(s.x - 1, s.y - 1, px.width + 2, px.height + 2); } // cut guides
      saveBlob(await toJpeg(c), `${name}-${sheetId}-x${sheet.slots.length}.jpg`);
    } catch (e) { console.error(e); } finally { setBusy(''); }
  };

  const specLabel = (s: IdSpec) => {
    const n = ui[`spec.${s.id}` as keyof Dict['ui']];
    if (s.kb) { const p = specPixels(s); return `${n} · ${p.width}×${p.height} px · ${s.kb.min ? `${s.kb.min}–${s.kb.max}` : `≤ ${s.kb.max}`} KB`; }
    return `${n} · ${s.id === 'us-2x2' ? '2×2 in' : `${s.widthMm}×${s.heightMm} mm`}`;
  };
  const specSelect = (
    <select id="idspec" value={specId} onChange={(e) => chooseSpec(e.target.value as IdSpecId)}>
      <optgroup label={ui.specGroupCn}>{ID_SPECS.filter((s) => s.group === 'cn').map((s) => <option key={s.id} value={s.id}>{specLabel(s)}</option>)}</optgroup>
      <optgroup label={ui.specGroupIntl}>{ID_SPECS.filter((s) => s.group === 'intl').map((s) => <option key={s.id} value={s.id}>{specLabel(s)}</option>)}</optgroup>
      <optgroup label={ui.specGroupWeb}>{ID_SPECS.filter((s) => s.group === 'web').map((s) => <option key={s.id} value={s.id}>{specLabel(s)}</option>)}</optgroup>
      <option value={CUSTOM}>{ui.custom}</option>
    </select>
  );

  if (camera) return <Camera ui={ui} spec={spec} outHeight={px.height} faceWasm={MEDIAPIPE_WASM} faceModel={FACE_MODEL} onCapture={take} onClose={() => setCamera(false)} />;

  if (!source) {
    return (
      <div className="id-start">
        <div className="id-choose">
          <button type="button" className="id-cam" onClick={() => setCamera(true)}>
            <span className="up"><CameraIcon size={28} strokeWidth={1.75} /></span>
            <strong>{ui.idTakePhoto}</strong>
            <span>{ui.idTakePhotoSub}</span>
          </button>
          <Dropzone onFiles={(f) => f[0] && take(f[0])} ui={ui} multiple={false} />
        </div>
        <div className="id-tips">
          <h2><Lightbulb size={17} />{ui.idTips}</h2>
          <ul>{[ui.idTip1, ui.idTip2, ui.idTip3, ui.idTip4].map((t) => <li key={t}>{t}</li>)}</ul>
          <p className="priv"><ShieldCheck size={16} />{ui.idModelNote.replace('{n}', String(FIRST_USE_MB))}</p>
        </div>
      </div>
    );
  }

  const pct = prog.total ? Math.min(100, (prog.loaded / prog.total) * 100) : 0;
  const custombg = !BGS.some(([v]) => v === bg);
  return (
    <div className="work id-work img-first">
      <div className="col">
        <div className="id-stage" aria-busy={phase !== 'done'}>
          {phase === 'done' && rect ? (
            <div className="id-photo">
              <canvas ref={preview} tabIndex={0} aria-label={ui.idDragHint} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={() => (drag.current = null)} onPointerCancel={() => (drag.current = null)} onKeyDown={nudge} />
              {guides && (
                <div className="id-guides" aria-hidden>
                  <i style={{ top: `${spec.top * 100}%` }} />
                  <i style={{ top: `${(spec.top + spec.head) * 100}%` }} />
                  <b />
                </div>
              )}
            </div>
          ) : phase === 'loading' ? (
            <div className="dl">
              <CloudDownload size={26} />
              <strong>{ui.downloadingModel}</strong>
              <div className="bar-progress big"><i style={{ width: `${pct}%` }} /></div>
              <span>{prog.total ? `${mb(prog.loaded)} / ${mb(prog.total)} ${ui.mb}` : '…'}</span>
              <small>{ui.modelOnce}</small>
            </div>
          ) : phase === 'working' ? (
            <div className="dl"><Loader2 className="spin" size={28} /><strong>{ui.idWorking}</strong></div>
          ) : (
            <div className="dl" role="alert">
              <AlertCircle size={26} color="var(--bad)" /><strong>{modelReady.current ? ui.cutoutFailed : ui.modelFailed}</strong>
              <button className="btn" onClick={() => process(source)}><RefreshCw size={16} />{ui.retry}</button>
            </div>
          )}
        </div>
        {phase === 'done' && (
          <>
            <p className="engine">{ui.idDragHint} · {px.width}×{px.height} px · 300 DPI</p>
            {!head && <p className="engine bad"><AlertCircle size={14} />{ui.idNoHead}</p>}
            {head && faceInfo === 'none' && <p className="engine bad"><AlertCircle size={14} />{ui.idNoFace}</p>}
            {head && faceInfo === 'many' && <p className="engine"><AlertCircle size={14} />{ui.idManyFaces}</p>}
            {head && faceInfo === 'failed' && <p className="engine bad"><AlertCircle size={14} />{ui.idFaceFailed}</p>}
            {head && faceInfo !== 'none' && !head.confident && <p className="engine bad"><AlertCircle size={14} />{ui.idCheckFraming}</p>}
            {checks ? <IdChecks ui={ui} checks={checks} spec={spec} percent={byPx} onStraighten={straighten} onReframe={moved ? () => setAdj({ zoom: 1, dx: 0, dy: 0 }) : undefined} />
              : rect && rect.height < px.height * 0.75 && <p className="engine bad"><AlertCircle size={14} />{ui.idfix_sharp}</p>}
            <figure className="id-sheet">
              <canvas ref={sheetPreview} aria-label={ui.printSheet} />
              <figcaption>{ui.sheetCount.replace('{n}', String(sheet.slots.length))}</figcaption>
            </figure>
          </>
        )}
      </div>

      <aside className="panel" aria-label={ui.settings}>
        <h2><SlidersHorizontal size={17} />{ui.settings}</h2>
        <div className="field">
          <label htmlFor="idspec">{ui.spec}</label>
          {specSelect}
          {specId === CUSTOM && (
            <div className="seg sm" role="radiogroup" aria-label={ui.idUnit}>
              {(['mm', 'px'] as const).map((u) => <button key={u} type="button" role="radio" aria-checked={customUnit === u} onClick={() => setCustomUnit(u)}>{u === 'mm' ? ui.idUnitMm : ui.idUnitPx}</button>)}
            </div>
          )}
          {specId === CUSTOM && customUnit === 'px' && (
            <div className="num">
              <label>{ui.widthPx}<input type="number" min={60} max={2400} step={1} value={customPx.width} onChange={(e) => setCustomPx((c) => ({ ...c, width: Math.max(60, Math.min(2400, Math.round(+e.target.value) || 60)) }))} /></label>
              <label>{ui.heightPx}<input type="number" min={60} max={2400} step={1} value={customPx.height} onChange={(e) => setCustomPx((c) => ({ ...c, height: Math.max(60, Math.min(2400, Math.round(+e.target.value) || 60)) }))} /></label>
            </div>
          )}
          {specId === CUSTOM && customUnit === 'mm' && (
            <div className="num">
              <label>{ui.widthMm}<input type="number" min={10} max={200} step={1} value={custom.widthMm} onChange={(e) => setCustom((c) => ({ ...c, widthMm: Math.max(10, Math.min(200, +e.target.value || 10)) }))} /></label>
              <label>{ui.heightMm}<input type="number" min={10} max={200} step={1} value={custom.heightMm} onChange={(e) => setCustom((c) => ({ ...c, heightMm: Math.max(10, Math.min(200, +e.target.value || 10)) }))} /></label>
            </div>
          )}
        </div>
        <div className="field">
          <span className="lbl">{ui.bgColor}</span>
          <div className="swatches" role="radiogroup" aria-label={ui.bgColor}>
            {BGS.map(([val, key]) => (
              <button key={val} type="button" role="radio" aria-checked={bg === val} aria-label={ui[key]} title={ui[key]} className="sw" style={{ '--sw': val } as React.CSSProperties} onClick={() => setBg(val)} />
            ))}
            <input type="color" className="sw" aria-label={ui.custom} title={ui.custom} data-on={custombg} value={custombg ? bg : '#7f8fa6'} onChange={(e) => setBg(e.target.value)} />
          </div>
          {spec.bg && bg.toLowerCase() !== spec.bg && <p className="hint">{ui.idBgRequired}</p>}
        </div>
        <div className="field">
          <label htmlFor="idzoom">{ui.idZoom}<output>{Math.round(adj.zoom * 100)}%</output></label>
          <div className="id-zoom">
            <button type="button" className="iconbtn" aria-label="−" onClick={() => setAdj((a) => ({ ...a, zoom: Math.max(0.5, a.zoom / 1.05) }))}><Minus size={15} /></button>
            <input id="idzoom" type="range" min={0.5} max={2.5} step={0.01} value={adj.zoom} disabled={phase !== 'done'} onChange={(e) => setAdj((a) => ({ ...a, zoom: +e.target.value }))} />
            <button type="button" className="iconbtn" aria-label="+" onClick={() => setAdj((a) => ({ ...a, zoom: Math.min(2.5, a.zoom * 1.05) }))}><Plus size={15} /></button>
          </div>
          <label htmlFor="idturn">{ui.idTurn}<output>{angle > 0 ? '+' : ''}{angle}°</output></label>
          <input id="idturn" type="range" min={-MAX_TURN} max={MAX_TURN} step={0.5} value={angle} disabled={phase !== 'done'} onChange={(e) => setAngle(+e.target.value)} />
          <div className="id-row">
            <button type="button" className="btn ghost sm" disabled={phase !== 'done'} onClick={() => { setAdj({ zoom: 1, dx: 0, dy: 0 }); setAngle(0); }}><RotateCcw size={14} />{ui.reset}</button>
            <label className="check"><input type="checkbox" checked={guides} onChange={(e) => setGuides(e.target.checked)} />{ui.idGuides}</label>
          </div>
        </div>
        <div className="field">
          <span className="lbl" id="idkb">{ui.idFileSize}</span>
          <div className="num" role="group" aria-labelledby="idkb">
            <label>{ui.idKbMin}<input type="number" min={0} max={10240} step={1} placeholder="—" value={kb.min} onChange={(e) => setKb((k) => ({ ...k, min: e.target.value }))} /></label>
            <label>{ui.idKbMax}<input type="number" min={0} max={10240} step={1} placeholder="—" value={kb.max} onChange={(e) => setKb((k) => ({ ...k, max: e.target.value }))} /></label>
          </div>
          <p className="hint">{spec.group === 'web' ? ui.idWebNote : ui.idFileSizeHint}</p>
        </div>
        {result && (
          <p className={`hint${result.fit === 'ok' ? '' : ' bad'}`} role="status">
            {result.fit === 'big' ? ui.idTooBig.replace('{kb}', String(kbMax))
              : `${ui.idSaved.replace('{kb}', result.kb.toFixed(result.kb < 10 ? 1 : 0)).replace('{q}', String(result.q)).replace('{px}', `${px.width}×${px.height}`)}${result.fit === 'small' ? ` ${ui.idTooSmall.replace('{kb}', String(kbMin))}` : ''}`}
          </p>
        )}
        <button className="btn primary wide" disabled={phase !== 'done' || !!busy} onClick={downloadPhoto}>
          {busy === 'photo' ? <Loader2 className="spin" size={18} /> : <Download size={17} />}{ui.downloadPhoto}
        </button>
        <div className="field">
          <span className="lbl" id="idsheet">{ui.printSheet}</span>
          <div className="seg" role="radiogroup" aria-labelledby="idsheet">
            {(['6in', 'a4'] as SheetId[]).map((s) => <button key={s} type="button" role="radio" aria-checked={sheetId === s} onClick={() => setSheetId(s)}>{s === '6in' ? ui.sheet6in : 'A4'}</button>)}
          </div>
        </div>
        <button className="btn wide" disabled={phase !== 'done' || !!busy || !sheet.slots.length} onClick={downloadSheet}>
          {busy === 'sheet' ? <Loader2 className="spin" size={18} /> : <Grid3x3 size={17} />}{ui.downloadSheet.replace('{n}', String(sheet.slots.length))}
        </button>
        <div className="id-row">
          <button className="btn ghost" onClick={() => { reset(); setCamera(true); }}><CameraIcon size={15} />{ui.camRetake}</button>
          <button className="btn ghost" onClick={reset}><RefreshCw size={15} />{ui.changeImage}</button>
        </div>
        <p className="priv"><ShieldCheck size={16} />{ui.privacyNote}</p>
      </aside>
    </div>
  );
}
