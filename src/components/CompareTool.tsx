import { useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, ShieldCheck, X } from 'lucide-react';
import { formatBytes, sourceSize } from '@core';
import CompareView from './CompareView';
import Dropzone from './Dropzone';
import type { Dict } from '../i18n';

interface Pic { file: File; url: string }

export default function CompareTool({ ui }: { ui: Dict['ui'] }) {
  const [pics, setPics] = useState<Pic[]>([]);
  // Object URLs are freed once no picture uses them, and all of them when leaving.
  const urls = useRef(new Set<string>());
  useEffect(() => {
    const live = new Set(pics.map((p) => p.url));
    for (const u of urls.current) if (!live.has(u)) { URL.revokeObjectURL(u); urls.current.delete(u); }
  }, [pics]);

  const add = (files: File[]) => {
    const next = files.slice(0, 2).map((file) => { const url = URL.createObjectURL(file); urls.current.add(url); return { file, url }; });
    // Two new pictures start over; one becomes the second.
    setPics((p) => (next.length === 2 ? next : [...p.slice(0, 1), ...next]));
  };

  if (!pics.length) return <><Dropzone onFiles={add} ui={ui} /><p className="hint cmp-start">{ui.cmpStart}</p></>;

  const [a, b] = pics;
  const sizeA = sourceSize(a!.file), sizeB = b ? sourceSize(b.file) : 0;
  const delta = b ? Math.round((sizeB / sizeA - 1) * 100) : 0;
  return (
    <div className="col">
      {a && b && <CompareView diff ui={ui} before={{ src: a.url, name: a.file.name }} after={{ src: b.url, name: b.file.name }} />}
      <ul className="files">
        {pics.map((p, i) => (
          <li key={p.url} className="file">
            <div className="th checker"><img src={p.url} alt="" /></div>
            <div className="info">
              <p className="name" title={p.file.name}>{p.file.name}</p>
              <p className="meta"><span>{i ? ui.cmpAfter : ui.cmpBefore}</span><b>{formatBytes(sourceSize(p.file))}</b>
                {i === 1 && delta !== 0 && <span className={`badge${delta > 0 ? ' up' : ''}`}>{delta > 0 ? '+' : '−'}{Math.abs(delta)}%</span>}</p>
            </div>
            <button type="button" className="iconbtn" title={ui.remove} aria-label={`${ui.remove}: ${p.file.name}`} onClick={() => setPics((s) => s.filter((x) => x !== p))}><X size={18} /></button>
          </li>
        ))}
      </ul>
      <div className="cmp-actions">
        {b && <button type="button" className="btn" onClick={() => setPics(([x, y]) => [y!, x!])}><ArrowLeftRight size={16} />{ui.cmpSwap}</button>}
        <Dropzone onFiles={add} ui={ui} compact label={b ? ui.cmpReplace : ui.cmpAdd} />
      </div>
      <p className="priv"><ShieldCheck size={16} />{ui.privacyNote}</p>
    </div>
  );
}
