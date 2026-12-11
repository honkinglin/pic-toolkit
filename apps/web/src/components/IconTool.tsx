import { useEffect, useRef, useState } from 'react';
import { AppWindow, Check, Copy, Download, Globe, Loader2, Smartphone, TabletSmartphone, ShieldCheck, SlidersHorizontal } from 'lucide-react';
import { buildIco, faviconHtmlSnippet, getPool, ICON_PACKS, ICO_SIZES, makeZip, prepareSource, webManifest, type IconPackId } from '@pic-toolkit/core';
import Dropzone from './Dropzone';
import { useEngine } from '../lib/useEngine';
import { saveBlob } from '../lib/download';
import type { Dict } from '../i18n';

interface Out { name: string; data: Uint8Array; url: string; size: number }

export default function IconTool({ ui }: { ui: Dict['ui'] }) {
  const [file, setFile] = useState<File | null>(null);
  const [thumb, setThumb] = useState('');
  const [pack, setPack] = useState<IconPackId>('favicon');
  const [padding, setPadding] = useState(0);
  const [bg, setBg] = useState('');
  const [outs, setOuts] = useState<Out[]>([]);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const engine = useEngine('png');
  const run = useRef(0);
  const urls = useRef<string[]>([]);

  useEffect(() => {
    if (!file) return;
    const t = ++run.current;
    setBusy(true);
    const timer = setTimeout(async () => {
      try {
        const pool = getPool();
        const source = await prepareSource(file);
        const render = async (size: number, pad: number, opaque?: boolean) =>
          new Uint8Array((await pool.run({ kind: 'render', file: source, size, padding: pad, background: bg || (opaque ? '#ffffff' : undefined) })).data);
        const specs = ICON_PACKS[pack];
        const datas = await Promise.all(specs.map((s) => render(s.size, s.padding ?? padding / 100, s.opaque)));
        const result: Out[] = specs.map((s, i) => ({ name: s.name, size: s.size, data: datas[i]!, url: '' }));
        if (pack === 'favicon') {
          const entries = await Promise.all(ICO_SIZES.map(async (s) => ({ size: s, data: await render(s, padding / 100) })));
          const ico = buildIco(entries);
          result.unshift({ name: 'favicon.ico', size: 48, data: new Uint8Array(await ico.arrayBuffer()), url: '' });
        }
        if (t !== run.current) return;
        urls.current.forEach(URL.revokeObjectURL);
        urls.current = [];
        for (const o of result) {
          const png = o.name.endsWith('.png') ? o : result.find((r) => r.name.endsWith('.png') && r.size === 32) ?? o;
          if (png === o) { o.url = URL.createObjectURL(new Blob([o.data as BlobPart], { type: 'image/png' })); urls.current.push(o.url); }
        }
        const fallback = result.find((r) => r.name === 'favicon-32x32.png')?.url ?? '';
        result.forEach((o) => { if (!o.url) o.url = fallback; });
        setOuts(result);
      } catch (e) { console.error(e); }
      finally { if (t === run.current) setBusy(false); }
    }, 200);
    return () => clearTimeout(timer);
  }, [file, pack, padding, bg]);

  useEffect(() => () => { urls.current.forEach(URL.revokeObjectURL); if (thumb) URL.revokeObjectURL(thumb); }, []); // eslint-disable-line

  const pick = (files: File[]) => {
    if (thumb) URL.revokeObjectURL(thumb);
    setFile(files[0]!); setThumb(URL.createObjectURL(files[0]!)); setOuts([]);
  };

  if (!file) return <Dropzone onFiles={pick} ui={ui} multiple={false} />;

  const files = [...outs.map((o) => ({ name: o.name, data: o.data })),
    ...(pack === 'favicon' || pack === 'pwa' ? [{ name: 'site.webmanifest', data: new TextEncoder().encode(webManifest()) }] : [])];
  const snippet = faviconHtmlSnippet();
  const packs: [IconPackId, string, typeof Globe][] = [
    ['favicon', ui.packFavicon, Globe], ['pwa', ui.packPwa, AppWindow], ['ios', ui.packIos, Smartphone], ['android', ui.packAndroid, TabletSmartphone],
  ];
  const swatches: [string, string, string?][] = [['', ui.transparent], ['#ffffff', ui.white, '#ffffff'], ['#000000', ui.black, '#000000']];
  const custom = bg && !['#ffffff', '#000000'].includes(bg);

  return (
    <div className="work">
      <div className="col">
        <div className="src">
          <div className="th checker file" style={{ padding: 6, width: 64, height: 64 }}><img src={thumb} alt="" style={{ width: '100%', height: '100%', objectFit: 'contain' }} /></div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <p className="name" style={{ margin: 0, fontWeight: 580, overflow: 'hidden', textOverflow: 'ellipsis' }}>{file.name}</p>
            <p className="meta" style={{ margin: 0, color: 'var(--muted)', fontSize: 13 }}>{busy ? <><Loader2 className="spin" size={13} style={{ verticalAlign: -2 }} /> {engine === 'loading' ? ui.loadingEncoder : ui.generating}</> : <span aria-hidden>{'\u00a0'}</span>}</p>
          </div>
          <Dropzone onFiles={pick} ui={ui} multiple={false} compact label={ui.changeImage} />
        </div>
        <div className="icons" style={{ opacity: busy ? 0.55 : 1, transition: 'opacity .15s' }}>
          {outs.map((o) => (
            <div className="ic" key={o.name}>
              <div className="box checker"><img src={o.url} alt="" width={Math.min(o.size, 64)} height={Math.min(o.size, 64)} /></div>
              <span>{o.name}<br />{o.size > 0 && o.name !== 'favicon.ico' ? `${o.size}×${o.size}` : '16 · 32 · 48'}</span>
              <button className="iconbtn" title={ui.download} aria-label={`${ui.download} ${o.name}`} onClick={() => saveBlob(new Blob([o.data as BlobPart]), o.name)}><Download size={16} /></button>
            </div>
          ))}
        </div>
        {pack === 'favicon' && outs.length > 0 && (
          <>
            <p className="sect-h">{ui.snippet}</p>
            <div className="code">
              <pre>{snippet}</pre>
              <button className="btn" onClick={async () => { await navigator.clipboard.writeText(snippet); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
                {copied ? <Check size={14} /> : <Copy size={14} />}{copied ? ui.copied : ui.copy}
              </button>
            </div>
          </>
        )}
      </div>

      <aside className="panel" aria-label={ui.settings}>
        <h2><SlidersHorizontal size={17} />{ui.settings}</h2>
        <div className="field">
          <span className="lbl" id="pk">{ui.pack}</span>
          <div className="seg grid2" role="radiogroup" aria-labelledby="pk">
            {packs.map(([id, label, Icon]) => (
              <button key={id} type="button" role="radio" aria-checked={pack === id} onClick={() => setPack(id)}><Icon size={15} />{label}</button>
            ))}
          </div>
        </div>
        <div className="field">
          <label htmlFor="pad">{ui.padding}<output>{padding}%</output></label>
          <input id="pad" type="range" min={0} max={30} value={padding} onChange={(e) => setPadding(+e.target.value)} />
        </div>
        <div className="field">
          <span className="lbl">{ui.bg}</span>
          <div className="swatches" role="radiogroup" aria-label={ui.bg}>
            {swatches.map(([val, label, color]) => (
              <button key={label} type="button" role="radio" aria-checked={bg === val} aria-label={label} title={label}
                className={`sw${val ? '' : ' checker'}`} style={color ? ({ '--sw': color } as React.CSSProperties) : undefined} onClick={() => setBg(val)} />
            ))}
            <input type="color" className="sw" aria-label={ui.custom} title={ui.custom} role="radio" aria-checked={!!custom}
              value={custom ? bg : '#3b5bff'} onChange={(e) => setBg(e.target.value)} />
          </div>
        </div>
        <button className="btn primary wide" disabled={busy || !outs.length} onClick={() => saveBlob(makeZip(files), `${pack}-icons.zip`)}>
          {busy ? <Loader2 className="spin" size={18} /> : <Download size={17} />}{ui.downloadAll}
        </button>
        <p className="priv"><ShieldCheck size={16} />{ui.privacyNote}</p>
      </aside>
    </div>
  );
}
