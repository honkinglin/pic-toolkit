import { useEffect, useRef, useState } from 'react';
import { Clapperboard, ClipboardPaste, FileCode2, FileText, ImageUp, Loader2, Plus } from 'lucide-react';
import { looksHeic, normalizeImageFiles } from '@core';
import type { Dict } from '../i18n';
import { dropFiles } from '../lib/dropFiles';

interface Props {
  onFiles: (files: File[]) => void; ui: Dict['ui']; multiple?: boolean; compact?: boolean; label?: string; kind?: 'image' | 'pdf' | 'video' | 'svg';
  /** Pass files through untouched (no HEIC → JPEG), e.g. to read their metadata. */
  raw?: boolean;
}

/** Images on the clipboard, via the async Clipboard API (a button, for phones and mouse users). */
async function clipboardImages(): Promise<File[]> {
  const out: File[] = [];
  for (const item of await navigator.clipboard.read()) {
    const type = item.types.find((t) => t.startsWith('image/'));
    if (type) out.push(new File([await item.getType(type)], `pasted-${out.length + 1}.${type.split('/')[1]!.replace('jpeg', 'jpg').replace(/\+.*/, '')}`, { type }));
  }
  return out;
}

const isPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
const isVideo = (f: File) => f.type.startsWith('video/') || /\.(mp4|m4v|mov|webm|mkv|ogv)$/i.test(f.name);
const isSvg = (f: File) => f.type === 'image/svg+xml' || /\.svg$/i.test(f.name);
const isImage = (f: File) => f.type.startsWith('image/') || /\.(svg|ico|avif|hei[cf])$/i.test(f.name);

export default function Dropzone({ onFiles, ui, multiple = true, compact = false, label, kind = 'image', raw = false }: Props) {
  const pdf = kind === 'pdf';
  const video = kind === 'video';
  const svgOnly = kind === 'svg';
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');
  // Known only in the browser (the page is pre-rendered): the paste button and the platform's shortcut.
  const [env, setEnv] = useState<{ read: boolean; mac: boolean }>({ read: false, mac: false });
  useEffect(() => setEnv({ read: !!navigator.clipboard?.read, mac: /Mac|iP(hone|ad|od)/.test(navigator.platform) }), []);

  const take = async (list: FileList | File[] | null) => {
    let files = Array.from(list ?? []).filter(pdf ? isPdf : video ? isVideo : svgOnly ? isSvg : isImage);
    if (!multiple) files = files.slice(0, 1);
    if (!files.length) return;
    setError('');
    if (pdf || video || svgOnly || raw || !files.some((f) => looksHeic(f) || !f.type)) return onFiles(files);
    // HEIC (iPhone) → JPEG once, here, so every tool can preview and process it.
    setReading(true);
    const ok: File[] = [];
    const settled = await Promise.allSettled(files.map((f) => normalizeImageFiles([f])));
    settled.forEach((r, i) => (r.status === 'fulfilled' ? ok.push(r.value[0]!) : setError(ui.heicFailed.replace('{name}', files[i]!.name))));
    setReading(false);
    if (ok.length) onFiles(ok);
  };

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      // One drop zone takes a paste, even when a page shows two.
      if (e.defaultPrevented || !e.clipboardData?.files.length) return;
      if (e.target instanceof HTMLElement && e.target.closest('input, textarea, [contenteditable]')) return;
      e.preventDefault();
      void take(e.clipboardData.files);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  });

  const common = {
    'aria-busy': reading,
    // The whole area is clickable for the mouse; the keyboard and screen readers get the button inside.
    onClick: () => input.current?.click(),
    onDragOver: (e: React.DragEvent) => { e.preventDefault(); setOver(true); },
    onDragLeave: () => setOver(false),
    onDrop: (e: React.DragEvent) => { e.preventDefault(); setOver(false); void dropFiles(e.dataTransfer).then(take, () => take(e.dataTransfer.files)); },
  };

  const paste = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setError('');
    const files = await clipboardImages().catch(() => []);
    if (files.length) void take(files);
    else setError(ui.pasteFailed);
  };
  const pasteLabel = env.mac ? ui.paste.replace('Ctrl+V', '⌘V') : ui.paste;

  return (
    <div className={`drop${compact ? ' compact' : ' checker'}${over ? ' over' : ''}`} {...common}>
      {reading ? (
        <span className="reading"><Loader2 className="spin" size={18} />{ui.readingHeic}</span>
      ) : compact ? (
        <button type="button" className="drop-btn"><Plus size={18} />{label ?? ui.addMore}</button>
      ) : (
        <div>
          <div className="up">{pdf ? <FileText size={28} strokeWidth={1.75} /> : svgOnly ? <FileCode2 size={28} strokeWidth={1.75} /> : video ? <Clapperboard size={28} strokeWidth={1.75} /> : <ImageUp size={28} strokeWidth={1.75} />}</div>
          <button type="button" className="drop-btn">
            <strong>{pdf ? ui.dropPdf : video ? ui.dropVideo : svgOnly ? ui.dropSvg : ui.drop}</strong>
            <span className="sub">{ui.dropSub}</span>
          </button>
          {env.read && !pdf && !video && !svgOnly
            ? <button type="button" className="hint" onClick={paste}><ClipboardPaste size={14} />{pasteLabel}</button>
            : <div className="hint"><ClipboardPaste size={14} />{pasteLabel}</div>}
          <div className="fmts">{(pdf ? ['PDF'] : video ? ['MP4', 'WebM', 'MOV'] : svgOnly ? ['SVG'] : ['PNG', 'JPG', 'WebP', 'AVIF', 'HEIC', 'SVG', 'GIF']).map((f) => <span key={f}>{f}</span>)}</div>
        </div>
      )}
      <input ref={input} type="file" accept={pdf ? 'application/pdf,.pdf' : video ? 'video/*,.mp4,.m4v,.mov,.webm,.mkv' : svgOnly ? 'image/svg+xml,.svg' : 'image/*,.svg,.ico,.avif,.heic,.heif'} multiple={multiple} hidden
        onChange={(e) => { void take(e.target.files); e.target.value = ''; }} />
      {error && <p className="drop-err" role="alert" onClick={(e) => e.stopPropagation()}>{error}</p>}
    </div>
  );
}
