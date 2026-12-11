import { useEffect, useRef, useState } from 'react';
import { ClipboardPaste, ImageUp, Loader2, Plus } from 'lucide-react';
import { looksHeic, normalizeImageFiles } from '@pic-toolkit/core';
import type { Dict } from '../i18n';

interface Props { onFiles: (files: File[]) => void; ui: Dict['ui']; multiple?: boolean; compact?: boolean; label?: string }

const isImage = (f: File) => f.type.startsWith('image/') || /\.(svg|ico|avif|hei[cf])$/i.test(f.name);

export default function Dropzone({ onFiles, ui, multiple = true, compact = false, label }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');

  const take = async (list: FileList | File[] | null) => {
    let files = Array.from(list ?? []).filter(isImage);
    if (!multiple) files = files.slice(0, 1);
    if (!files.length) return;
    setError('');
    if (!files.some((f) => looksHeic(f) || !f.type)) return onFiles(files);
    // HEIC (iPhone) → JPEG once, here, so every tool can preview and process it.
    setReading(true);
    const ok: File[] = [];
    const settled = await Promise.allSettled(files.map((f) => normalizeImageFiles([f])));
    settled.forEach((r, i) => (r.status === 'fulfilled' ? ok.push(r.value[0]!) : setError(ui.heicFailed.replace('{name}', files[i]!.name))));
    setReading(false);
    if (ok.length) onFiles(ok);
  };

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => void take(e.clipboardData?.files ?? null);
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  });

  const common = {
    'aria-busy': reading,
    role: 'button' as const,
    tabIndex: 0,
    onClick: () => input.current?.click(),
    onKeyDown: (e: React.KeyboardEvent) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), input.current?.click()),
    onDragOver: (e: React.DragEvent) => { e.preventDefault(); setOver(true); },
    onDragLeave: () => setOver(false),
    onDrop: (e: React.DragEvent) => { e.preventDefault(); setOver(false); void take(e.dataTransfer.files); },
  };

  return (
    <div className={`drop${compact ? ' compact' : ' checker'}${over ? ' over' : ''}`} {...common}>
      {reading ? (
        <span className="reading"><Loader2 className="spin" size={18} />{ui.readingHeic}</span>
      ) : compact ? (
        <><Plus size={18} />{label ?? ui.addMore}</>
      ) : (
        <div>
          <div className="up"><ImageUp size={28} strokeWidth={1.75} /></div>
          <strong>{ui.drop}</strong>
          <div className="sub">{ui.dropSub}</div>
          <div className="hint"><ClipboardPaste size={14} />{ui.paste}</div>
          <div className="fmts">{['PNG', 'JPG', 'WebP', 'AVIF', 'HEIC', 'SVG', 'GIF'].map((f) => <span key={f}>{f}</span>)}</div>
        </div>
      )}
      <input ref={input} type="file" accept="image/*,.svg,.ico,.avif,.heic,.heif" multiple={multiple} hidden
        onChange={(e) => { void take(e.target.files); e.target.value = ''; }} />
      {error && <p className="drop-err" role="alert" onClick={(e) => e.stopPropagation()}>{error}</p>}
    </div>
  );
}
