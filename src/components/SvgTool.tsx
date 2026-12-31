import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Check, Copy, Download, Loader2, ShieldCheck, SlidersHorizontal, X } from 'lucide-react';
import { formatBytes, makeZip, SVG_DEFAULTS, SvgOptimizer, type SvgOptions } from '@core';
import Dropzone from './Dropzone';
import { saveBlob } from '../lib/download';
import { copyText } from '../lib/copy';
import { merged, usePersisted } from '../lib/usePersisted';
import type { Dict } from '../i18n';

/** Settings settle for this long before everything is optimized again. */
const DEBOUNCE_MS = 200;
const bytes = (s: string) => new Blob([s]).size;
const svgUrl = (s: string) => URL.createObjectURL(new Blob([s], { type: 'image/svg+xml' }));
const fmt = (s: string, vars: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));

interface Item { id: number; name: string; src: string; srcUrl: string; out?: string; outUrl?: string; error?: boolean }
let seq = 0;

export default function SvgTool({ ui }: { ui: Dict['ui'] }) {
  const [items, setItems] = useState<Item[]>([]);
  const [sel, setSel] = useState(0);
  const [o, setO] = usePersisted<SvgOptions>('svg.options', SVG_DEFAULTS, merged(SVG_DEFAULTS));
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState('');
  const [copied, setCopied] = useState(false);
  const worker = useRef<SvgOptimizer | null>(null);
  const run = useRef(0);

  useEffect(() => () => worker.current?.dispose(), []);
  // Object URLs of removed items and old results are freed as they go.
  const urls = useRef(new Set<string>());
  useEffect(() => {
    const live = new Set(items.flatMap((i) => [i.srcUrl, i.outUrl ?? '']));
    for (const u of urls.current) if (!live.has(u)) { URL.revokeObjectURL(u); urls.current.delete(u); }
    live.forEach((u) => u && urls.current.add(u));
  }, [items]);

  const add = async (files: { name: string; text: string }[]) => {
    const next = files.map((f) => ({ id: ++seq, name: f.name, src: f.text, srcUrl: svgUrl(f.text) }));
    setItems((p) => { setSel(p.length); return [...p, ...next]; });
  };
  const addFiles = async (files: File[]) => add(await Promise.all(files.map(async (f) => ({ name: /\.svg$/i.test(f.name) ? f.name : `${f.name}.svg`, text: await f.text() }))));
  const addCode = () => { if (code.trim()) { void add([{ name: 'pasted.svg', text: code.trim() }]); setCode(''); } };
  const remove = (id: number) => setItems((p) => { const n = p.filter((i) => i.id !== id); setSel((s) => Math.min(s, Math.max(0, n.length - 1))); return n; });

  // Optimize everything again when the files or the settings change (debounced; a newer run wins).
  const key = items.map((i) => i.id).join(',');
  useEffect(() => {
    const r = ++run.current;
    // Busy from the first moment, so the results of the old settings can't be downloaded meanwhile.
    setBusy(items.length > 0);
    if (!items.length) return;
    const timer = setTimeout(async () => {
      const w = (worker.current ??= new SvgOptimizer());
      const done = await Promise.all(items.map((i) => w.optimize(i.src, o).then((out) => ({ id: i.id, out }), () => ({ id: i.id, out: undefined }))));
      if (r !== run.current) return;
      const byId = new Map(done.map((d) => [d.id, d.out]));
      setItems((p) => p.map((i) => {
        if (!byId.has(i.id)) return i;
        const out = byId.get(i.id);
        return out === undefined ? { ...i, out: undefined, outUrl: undefined, error: true } : { ...i, out, outUrl: svgUrl(out), error: false };
      }));
      setBusy(false);
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [key, o]); // eslint-disable-line

  const total = useMemo(() => items.reduce((t, i) => (i.out ? { a: t.a + bytes(i.src), b: t.b + bytes(i.out) } : t), { a: 0, b: 0 }), [items]);
  const cur = items[sel];
  const pct = (a: number, b: number) => Math.round((1 - b / a) * 100);
  const save = (i: Item) => i.out && saveBlob(new Blob([i.out], { type: 'image/svg+xml' }), i.name);
  const saveAll = () => {
    const ok = items.filter((i) => i.out);
    if (ok.length === 1) save(ok[0]!);
    else saveBlob(makeZip(ok.map((i) => ({ name: i.name, data: new TextEncoder().encode(i.out!) }))), 'svg-optimized.zip');
  };
  const copy = async () => {
    if (!cur?.out || !(await copyText(cur.out))) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const pasteBox = (
    <div className="sv-code">
      <label htmlFor="svcode">{ui.svPasteCode}</label>
      <textarea id="svcode" rows={3} spellCheck={false} placeholder="<svg xmlns=&quot;http://www.w3.org/2000/svg&quot; …" value={code} onChange={(e) => setCode(e.target.value)} />
      <button type="button" className="btn" disabled={!code.trim()} onClick={addCode}>{ui.svAddCode}</button>
    </div>
  );

  if (!items.length) return <><Dropzone onFiles={(f) => void addFiles(f)} ui={ui} kind="svg" />{pasteBox}</>;

  return (
    <div className="work">
      <div className="col">
        {cur && (
          <div className="sv-compare">
            {([[ui.svOriginal, cur.srcUrl, bytes(cur.src)], [ui.svOptimized, cur.outUrl, cur.out ? bytes(cur.out) : 0]] as const).map(([label, url, n], k) => (
              <figure key={k} className="checker">
                {url ? <img src={url} alt={`${label}: ${cur.name}`} /> : cur.error && k ? <AlertCircle size={26} color="var(--bad)" /> : <Loader2 className="spin" size={22} />}
                <figcaption>{label}{n ? ` · ${formatBytes(n)}` : ''}</figcaption>
              </figure>
            ))}
          </div>
        )}
        <ul className="files">
          {items.map((it, i) => {
            const a = bytes(it.src), b = it.out ? bytes(it.out) : 0;
            return (
              <li key={it.id} className={`file${i === sel ? ' on' : ''}`}>
                <button type="button" className="sv-pick" aria-pressed={i === sel} onClick={() => setSel(i)}>
                  <div className="th checker"><img src={it.srcUrl} alt="" /></div>
                  <div className="info">
                    <p className="name" title={it.name}>{it.name}</p>
                    <p className="meta">
                      {it.error ? <span className="bad">{ui.svInvalid}</span>
                        : it.out ? <><span>{formatBytes(a)}</span>→<b>{formatBytes(b)}</b><span className={`badge${b > a ? ' up' : ''}`}>{b > a ? '+' : '−'}{Math.abs(pct(a, b))}%</span></>
                        : <span>{formatBytes(a)}</span>}
                    </p>
                  </div>
                </button>
                {it.error && <AlertCircle className="bad" size={20} />}
                {it.out && <button className="iconbtn" title={ui.download} aria-label={ui.download} onClick={() => save(it)}><Download size={18} /></button>}
                <button className="iconbtn" title={ui.remove} aria-label={ui.remove} onClick={() => remove(it.id)}><X size={18} /></button>
              </li>
            );
          })}
        </ul>
        <Dropzone onFiles={(f) => void addFiles(f)} ui={ui} kind="svg" compact />
        {pasteBox}
      </div>
      <aside className="panel" aria-label={ui.settings}>
        <h2><SlidersHorizontal size={17} />{ui.settings}</h2>
        <div className="field">
          <label htmlFor="svp">{ui.svPrecision}<output>{o.precision}</output></label>
          <input id="svp" type="range" min={1} max={5} step={1} value={o.precision} onChange={(e) => setO({ ...o, precision: +e.target.value })} />
          <p className="hint">{ui.svPrecisionHint}</p>
        </div>
        <label className="check"><input type="checkbox" checked={o.responsive} onChange={(e) => setO({ ...o, responsive: e.target.checked })} />{ui.svResponsive}</label>
        <label className="check"><input type="checkbox" checked={o.keepIds} onChange={(e) => setO({ ...o, keepIds: e.target.checked })} />{ui.svKeepIds}</label>
        <label className="check"><input type="checkbox" checked={o.pretty} onChange={(e) => setO({ ...o, pretty: e.target.checked })} />{ui.svPretty}</label>
        {total.a > 0 && <p className="engine out" role="status">{busy ? <Loader2 className="spin" size={14} /> : null}{fmt(ui.svTotal, { from: formatBytes(total.a), to: formatBytes(total.b), pct: pct(total.a, total.b) })}</p>}
        <button className="btn wide" disabled={!cur?.out || busy} onClick={() => void copy()}>{copied ? <Check size={17} /> : <Copy size={17} />}{copied ? ui.copied : ui.svCopyCode}</button>
        <button className="btn primary wide" disabled={!items.some((i) => i.out) || busy} onClick={saveAll}><Download size={17} />{items.filter((i) => i.out).length > 1 ? ui.downloadAll : ui.download}</button>
        <p className="priv"><ShieldCheck size={16} />{ui.privacyNote}</p>
      </aside>
    </div>
  );
}
