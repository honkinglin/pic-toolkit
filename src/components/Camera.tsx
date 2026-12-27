import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Camera as CameraIcon, Check, RotateCw, ScanFace, Sun, SwitchCamera, Timer, Users, X, ZoomIn, ZoomOut,
} from 'lucide-react';
import { detectFace, frameHint, guideFor, headFromFace, previewCrop, type FrameHint, type IdSpec } from '@core';
import type { Dict } from '../i18n';

interface Props {
  ui: Dict['ui'];
  /** Photo shape and head placement, for the on-screen guide and the hints. */
  spec: Pick<IdSpec, 'widthMm' | 'heightMm' | 'head' | 'top'>;
  /** Height of the finished photo, px. */
  outHeight: number;
  /** Where the face detector lives. */
  faceWasm: string;
  faceModel: string;
  onCapture: (file: File) => void;
  onClose: () => void;
}

type CamError = 'denied' | 'none' | 'insecure' | 'other';

const HINTS: Record<FrameHint, [typeof X, keyof Dict['ui']]> = {
  none: [ScanFace, 'camNoFace'], closer: [ZoomIn, 'camCloser'], back: [ZoomOut, 'camBack'],
  left: [ArrowLeft, 'camLeft'], right: [ArrowRight, 'camRight'], up: [ArrowUp, 'camUp'], down: [ArrowDown, 'camDown'],
  turn: [ScanFace, 'camTurn'], tilt: [RotateCw, 'camTilt'], many: [Users, 'camMany'],
  dark: [Sun, 'camDark'], bright: [Sun, 'camBright'], side: [Sun, 'camSide'], ok: [Check, 'camGood'],
};
/** Height of the frame the hints are worked out on, px. */
const LOOK_H = 640;

/** Live camera preview with a framing guide and hints, optional 3-second timer, front/back switch. */
export default function Camera({ ui, spec, outHeight, faceWasm, faceModel, onCapture, onClose }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  const [error, setError] = useState<CamError | null>(null);
  const [ready, setReady] = useState(false);
  const [timer, setTimer] = useState(true);
  const [count, setCount] = useState<number | null>(null);
  const [multi, setMulti] = useState(false);
  const [hint, setHint] = useState<FrameHint | null>(null);
  const countdown = useRef<number>(0);
  const root = useRef<HTMLDivElement>(null);
  // Bring the whole camera (preview + shutter) on screen; the page header pushes it down on phones.
  useEffect(() => {
    root.current?.focus({ preventScroll: true });
    root.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, []);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let live = true;
    setReady(false);
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) { setError(window.isSecureContext ? 'none' : 'insecure'); return; }
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: facing, width: { ideal: 1920 }, height: { ideal: 1920 } }, audio: false })
      .then(async (s) => {
        if (!live) { s.getTracks().forEach((t) => t.stop()); return; }
        stream = s;
        const v = video.current!;
        v.srcObject = s;
        await v.play().catch(() => {});
        setReady(true);
        const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
        setMulti(devices.filter((d) => d.kind === 'videoinput').length > 1);
      })
      .catch((e: DOMException) => {
        if (!live) return;
        setError(e?.name === 'NotAllowedError' || e?.name === 'SecurityError' ? 'denied' : e?.name === 'NotFoundError' || e?.name === 'OverconstrainedError' ? 'none' : 'other');
      });
    return () => { live = false; stream?.getTracks().forEach((t) => t.stop()); clearInterval(countdown.current); };
  }, [facing]);

  // Hints: look at a small copy of the preview a few times a second. The detector runs on this thread, so
  // it rests three times as long as it worked and slow phones stay usable. If it can't load, the general
  // tip stays on screen and the camera works as before.
  const { widthMm, heightMm, head, top } = spec;
  const guide = guideFor(spec);
  useEffect(() => {
    if (!ready) return;
    let live = true, wait = 0, shown: FrameHint | undefined, seen: FrameHint | undefined;
    const g = guideFor({ widthMm, heightMm, head, top });
    const small = document.createElement('canvas');
    small.height = LOOK_H; small.width = LOOK_H * 0.75;
    const ctx = small.getContext('2d', { willReadFrequently: true })!;
    const look = async () => {
      const v = video.current;
      if (!live) return;
      let took = 0;
      if (v?.videoWidth && !document.hidden) {
        const r = previewCrop(v.videoWidth, v.videoHeight);
        ctx.drawImage(v, r.x, r.y, r.width, r.height, 0, 0, small.width, small.height);
        const t = performance.now();
        const found = await detectFace(small, faceWasm, faceModel);
        took = performance.now() - t;
        if (!live) return;
        const h = found && headFromFace(found.face, () => 0, small.width, small.height); // no cut-out yet: typical hair height
        const next = frameHint(found && h && {
          head: { top: h.top / LOOK_H, chin: h.chin / LOOK_H, cx: h.cx / small.width },
          state: found.state, count: found.count, mirrored: facing === 'user',
          minHead: (0.8 * outHeight * head) / r.height, // the check after shooting asks for 0.75
        }, g, shown);
        // Twice in a row, so one odd frame doesn't change the text.
        if (next === seen && next !== shown) { shown = next; setHint(next); }
        seen = next;
      }
      wait = window.setTimeout(run, Math.min(1500, Math.max(200, took * 3)));
    };
    const run = () => void look().catch((e) => { console.warn('Live hints unavailable', e); if (live) setHint(null); });
    run();
    return () => { live = false; clearTimeout(wait); setHint(null); };
  }, [ready, facing, widthMm, heightMm, head, top, outHeight, faceWasm, faceModel]);

  const shoot = async () => {
    const v = video.current;
    if (!v || !v.videoWidth) return;
    const c = new OffscreenCanvas(v.videoWidth, v.videoHeight);
    c.getContext('2d')!.drawImage(v, 0, 0); // un-mirrored: the photo shows the person as others see them
    const blob = await c.convertToBlob({ type: 'image/jpeg', quality: 0.95 });
    onCapture(new File([blob], `camera-${Date.now()}.jpg`, { type: 'image/jpeg' }));
  };

  const press = () => {
    if (count !== null) { clearInterval(countdown.current); setCount(null); return; } // tap again to cancel
    if (!timer) return void shoot();
    let n = 3;
    setCount(n);
    countdown.current = window.setInterval(() => {
      n -= 1;
      if (n > 0) setCount(n);
      else { clearInterval(countdown.current); setCount(null); void shoot(); }
    }, 1000);
  };

  const [HintIcon, hintKey] = HINTS[hint ?? 'none'];
  const msg = error && { denied: ui.camDenied, none: ui.camNone, insecure: ui.camInsecure, other: ui.camOther }[error];

  return (
    <div className="cam" ref={root} tabIndex={-1} onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }} role="dialog" aria-label={ui.idTakePhoto}>
      <div className="cam-view">
        <video ref={video} playsInline muted autoPlay className={facing === 'user' ? 'mirror' : ''} />
        {ready && (
          <svg className="cam-guide" viewBox="0 0 300 400" preserveAspectRatio="none" aria-hidden>
            {(() => {
              const fw = guide.w * 300, fh = guide.h * 400, fx = guide.x * 300, fy = guide.y * 400;
              const hh = guide.headH * 400, hw = hh * 0.74, cx = 150, cy = guide.headY * 400;
              return (
                <>
                  <path fillRule="evenodd" fill="rgba(0,0,0,.45)" d={`M0 0H300V400H0Z M${fx} ${fy}h${fw}v${fh}h${-fw}Z`} />
                  <rect x={fx} y={fy} width={fw} height={fh} fill="none" stroke="#fff" strokeOpacity=".7" strokeWidth="1.5" />
                  <ellipse cx={cx} cy={cy} rx={hw / 2} ry={hh / 2} fill="none" stroke={hint === 'ok' ? '#4fd1a1' : '#fff'} strokeWidth={hint === 'ok' ? 3 : 2} strokeDasharray={hint === 'ok' ? undefined : '6 5'} />
                </>
              );
            })()}
          </svg>
        )}
        <div className="cam-live" role="status">
          {ready && hint && <span key={hint} data-hint={hint}><HintIcon size={18} aria-hidden />{ui[hintKey] as string}</span>}
        </div>
        {count !== null && <div className="cam-count" aria-live="assertive">{count}</div>}
        {msg && <div className="cam-err" role="alert"><AlertCircle size={26} /><p>{msg}</p></div>}
        <button type="button" className="cam-close iconbtn" onClick={onClose} aria-label={ui.close}><X size={18} /></button>
      </div>
      {ready && <p className="cam-hint">{ui.camHint}</p>}
      <div className="cam-bar">
        <button type="button" className={`btn ghost sm${timer ? ' on' : ''}`} aria-pressed={timer} onClick={() => setTimer((t) => !t)}><Timer size={16} />{ui.camTimer}</button>
        <button type="button" className="cam-shutter" disabled={!ready} onClick={press} aria-label={count !== null ? ui.cancel : ui.camCapture}>
          <CameraIcon size={24} />
        </button>
        <button type="button" className="btn ghost sm" disabled={!multi || !ready} onClick={() => setFacing((f) => (f === 'user' ? 'environment' : 'user'))}><SwitchCamera size={16} />{ui.camSwitch}</button>
      </div>
    </div>
  );
}
