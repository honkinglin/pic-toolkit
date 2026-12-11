import { useEffect, useRef, useState } from 'react';
import { ClipboardPaste, ImageUp, Plus } from 'lucide-react';
import type { Dict } from '../i18n';

interface Props { onFiles: (files: File[]) => void; ui: Dict['ui']; multiple?: boolean; compact?: boolean; label?: string }

const isImage = (f: File) => f.type.startsWith('image/') || /\.(svg|ico|avif|heic)$/i.test(f.name);

export default function Dropzone({ onFiles, ui, multiple = true, compact = false, label }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);

  const take = (list: FileList | File[] | null) => {
    const files = Array.from(list ?? []).filter(isImage);
    if (files.length) onFiles(multiple ? files : files.slice(0, 1));
  };

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => take(e.clipboardData?.files ?? null);
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  });

  const common = {
    role: 'button' as const,
    tabIndex: 0,
    onClick: () => input.current?.click(),
    onKeyDown: (e: React.KeyboardEvent) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), input.current?.click()),
    onDragOver: (e: React.DragEvent) => { e.preventDefault(); setOver(true); },
    onDragLeave: () => setOver(false),
    onDrop: (e: React.DragEvent) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files); },
  };

  return (
    <div className={`drop${compact ? ' compact' : ' checker'}${over ? ' over' : ''}`} {...common}>
      {compact ? (
        <><Plus size={18} />{label ?? ui.addMore}</>
      ) : (
        <div>
          <div className="up"><ImageUp size={28} strokeWidth={1.75} /></div>
          <strong>{ui.drop}</strong>
          <div className="sub">{ui.dropSub}</div>
          <div className="hint"><ClipboardPaste size={14} />{ui.paste}</div>
          <div className="fmts">{['PNG', 'JPG', 'WebP', 'AVIF', 'SVG', 'GIF', 'BMP'].map((f) => <span key={f}>{f}</span>)}</div>
        </div>
      )}
      <input ref={input} type="file" accept="image/*,.svg,.ico,.avif,.heic" multiple={multiple} hidden
        onChange={(e) => { take(e.target.files); e.target.value = ''; }} />
    </div>
  );
}
