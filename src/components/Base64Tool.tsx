import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Check, Copy, Download, ShieldCheck, SlidersHorizontal } from 'lucide-react';
import { base64Snippets, bytesToBase64, EXT_OF, formatBytes, parseBase64Image, sniffImageType } from '@core';
import Dropzone from './Dropzone';
import { copyText } from '../lib/copy';
import { saveBlob } from '../lib/download';
import type { Dict } from '../i18n';

type Mode = 'encode' | 'decode';
type Out = 'dataUri' | 'base64' | 'html' | 'css' | 'markdown';
const OUTS: [Out, string][] = [['dataUri', 'Data URI'], ['base64', 'Base64'], ['html', 'HTML'], ['css', 'CSS'], ['markdown', 'Markdown']];
/** Above this, inlining an image usually costs more than it saves. */
const BIG = 100 * 1024;
const fmt = (s: string, vars: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));

export default function Base64Tool({ ui }: { ui: Dict['ui'] }) {
  const [mode, setMode] = useState<Mode>('encode');
  const [enc, setEnc] = useState<{ name: string; size: number; dataUri: string } | null>(null);
  const [out, setOut] = useState<Out>('dataUri');
  const [text, setText] = useState('');
  const [copied, setCopied] = useState(false);
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);

  const encode = async (files: File[]) => {
    const f = files[0]!;
    const bytes = new Uint8Array(await f.arrayBuffer());
    const mime = sniffImageType(bytes) ?? (f.type || 'application/octet-stream');
    setEnc({ name: f.name, size: f.size, dataUri: `data:${mime};base64,${bytesToBase64(bytes)}` });
  };

  const snippets = useMemo(() => (enc ? base64Snippets(enc.dataUri, enc.name.replace(/\.[^.]+$/, '')) : null), [enc]);
  const parsed = useMemo(() => (text.trim() ? parseBase64Image(text) : null), [text]);
  const decoded = parsed && 'bytes' in parsed ? parsed : null;
  const url = useMemo(() => (decoded ? URL.createObjectURL(new Blob([decoded.bytes], { type: decoded.mime })) : ''), [decoded]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  useEffect(() => setDims(null), [url]);

  const copy = async (s: string) => { if (await copyText(s)) { setCopied(true); setTimeout(() => setCopied(false), 1400); } };

  const modeBar = (
    <div className="seg gf-modes" role="radiogroup" aria-label={ui.gfMode}>
      {(['encode', 'decode'] as Mode[]).map((m) => <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => setMode(m)}>{ui[`b64_${m}`]}</button>)}
    </div>
  );

  if (mode === 'encode') {
    if (!enc || !snippets) return <>{modeBar}<Dropzone onFiles={encode} ui={ui} multiple={false} raw /></>;
    const value = snippets[out];
    return (
      <>
        {modeBar}
        <div className="work img-first">
          <div className="col">
            <div className="stagewrap checker b64-preview"><img src={enc.dataUri} alt={enc.name} /></div>
            <div className="seg" role="radiogroup" aria-label={ui.format}>
              {OUTS.map(([o, l]) => <button key={o} type="button" role="radio" aria-checked={out === o} onClick={() => setOut(o)}>{l}</button>)}
            </div>
            <textarea className="b64-text" readOnly value={value} aria-label={ui.b64Result} onFocus={(e) => e.currentTarget.select()} />
            <Dropzone onFiles={encode} ui={ui} multiple={false} raw compact label={ui.changeImage} />
          </div>
          <aside className="panel" aria-label={ui.settings}>
            <h2><SlidersHorizontal size={17} />{ui.settings}</h2>
            <p className="engine">{fmt(ui.b64Sizes, { file: formatBytes(enc.size), text: formatBytes(value.length) })}</p>
            {enc.size > BIG && <p className="hint">{ui.b64Big}</p>}
            <button className="btn primary wide" onClick={() => void copy(value)}>
              {copied ? <Check size={17} /> : <Copy size={17} />}{copied ? ui.copied : fmt(ui.b64Copy, { what: OUTS.find(([o]) => o === out)![1] })}
            </button>
            <button className="btn wide" onClick={() => saveBlob(new Blob([value], { type: 'text/plain' }), `${enc.name.replace(/\.[^.]+$/, '')}.txt`)}>
              <Download size={16} />{ui.b64Txt}
            </button>
            <p className="priv"><ShieldCheck size={16} />{ui.privacyNote}</p>
          </aside>
        </div>
      </>
    );
  }

  const error = parsed && 'error' in parsed ? ui[`b64Err_${parsed.error.replace('-', '')}` as 'b64Err_invalid'] : '';
  return (
    <>
      {modeBar}
      <div className="work img-first">
        <div className="col">
          <textarea className="b64-text b64-in" value={text} onChange={(e) => setText(e.target.value)} placeholder={ui.b64Paste} aria-label={ui.b64Paste} spellCheck={false} />
          {error && <p className="gf-error" role="alert"><AlertCircle size={16} />{error}</p>}
          {decoded && (
            <div className="stagewrap checker b64-preview">
              <img src={url} alt="" onLoad={(e) => setDims({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} />
            </div>
          )}
        </div>
        <aside className="panel" aria-label={ui.settings}>
          <h2><SlidersHorizontal size={17} />{ui.settings}</h2>
          {decoded
            ? <p className="engine out">{decoded.mime.replace('image/', '').toUpperCase()}{dims ? ` · ${dims.w}×${dims.h}` : ''} · {formatBytes(decoded.bytes.length)}</p>
            : <p className="hint">{ui.b64DecodeHint}</p>}
          <button className="btn primary wide" disabled={!decoded}
            onClick={() => decoded && saveBlob(new Blob([decoded.bytes], { type: decoded.mime }), `image.${EXT_OF[decoded.mime] ?? 'bin'}`)}>
            <Download size={17} />{ui.download}
          </button>
          <p className="priv"><ShieldCheck size={16} />{ui.privacyNote}</p>
        </aside>
      </div>
    </>
  );
}
