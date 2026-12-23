import { useEffect, useRef, useState } from 'react';
import { AlertCircle, Camera as CameraIcon, SwitchCamera, Timer, X } from 'lucide-react';
import type { Dict } from '../i18n';

interface Props {
  ui: Dict['ui'];
  /** Final photo aspect (width / height) and head placement, for the on-screen guide. */
  aspect: number;
  head: number;
  top: number;
  onCapture: (file: File) => void;
  onClose: () => void;
}

type CamError = 'denied' | 'none' | 'insecure' | 'other';

/** Live camera preview with a framing guide, optional 3-second timer, front/back switch. */
export default function Camera({ ui, aspect, head, top, onCapture, onClose }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  const [error, setError] = useState<CamError | null>(null);
  const [ready, setReady] = useState(false);
  const [timer, setTimer] = useState(true);
  const [count, setCount] = useState<number | null>(null);
  const [multi, setMulti] = useState(false);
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

  // Guide: the photo frame (spec aspect) filling 86% of the preview height, head oval inside it.
  const frameH = 86, frameW = Math.min(92, frameH * aspect * (4 / 3)); // preview box is 3:4
  const msg = error && { denied: ui.camDenied, none: ui.camNone, insecure: ui.camInsecure, other: ui.camOther }[error];

  return (
    <div className="cam" ref={root} tabIndex={-1} onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }} role="dialog" aria-label={ui.idTakePhoto}>
      <div className="cam-view">
        <video ref={video} playsInline muted autoPlay className={facing === 'user' ? 'mirror' : ''} />
        {ready && (
          <svg className="cam-guide" viewBox="0 0 300 400" preserveAspectRatio="none" aria-hidden>
            {(() => {
              const fw = (frameW / 100) * 300, fh = (frameH / 100) * 400, fx = (300 - fw) / 2, fy = (400 - fh) / 2;
              const hh = head * fh, hw = hh * 0.74, cx = 150, cy = fy + top * fh + hh / 2;
              return (
                <>
                  <path fillRule="evenodd" fill="rgba(0,0,0,.45)" d={`M0 0H300V400H0Z M${fx} ${fy}h${fw}v${fh}h${-fw}Z`} />
                  <rect x={fx} y={fy} width={fw} height={fh} fill="none" stroke="#fff" strokeOpacity=".7" strokeWidth="1.5" />
                  <ellipse cx={cx} cy={cy} rx={hw / 2} ry={hh / 2} fill="none" stroke="#fff" strokeWidth="2" strokeDasharray="6 5" />
                </>
              );
            })()}
          </svg>
        )}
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
