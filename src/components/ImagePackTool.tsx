import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Download, Loader2, Play, ShieldCheck, SlidersHorizontal, Square, Trash2, X } from 'lucide-react';
import { formatBytes, isAbort, isAnimated, makeImagePack, makeZip, PACK_FORMATS, PACK_WIDTHS, pictureHtml, uniqueNames, webName, type ImagePack, type PackFile, type PackFormat } from '@core';
import Dropzone from './Dropzone';
import { useAnnounce } from '../lib/announce';
import { copyText } from '../lib/copy';
import { saveBlob } from '../lib/download';
import { useEngine } from '../lib/useEngine';
import { numberIn, usePersisted } from '../lib/usePersisted';
import type { Dict } from '../i18n';

interface Item { id: number; file: File; thumb: string; pack?: ImagePack; failed?: boolean; moving?: boolean }
const LABEL: Record<PackFormat, string> = { avif: 'AVIF', webp: 'WebP' };
const isBool = (v: unknown) => (typeof v === 'boolean' ? v : undefined);
const isText = (v: unknown) => (typeof v === 'string' ? v : undefined);
/** A stored selection: known options only, at least one. */
const someOf = <T,>(all: readonly T[]) => (v: unknown) => {
  const kept = Array.isArray(v) ? all.filter((x) => v.includes(x)) : [];
  return kept.length ? kept : undefined;
};
const total = (files: PackFile[]) => files.reduce((n, f) => n + f.blob.size, 0);

let seq = 0;

export default function ImagePackTool({ ui }: { ui: Dict['ui'] }) {
  const [items, setItems] = useState<Item[]>([]);
  const [widths, setWidths] = usePersisted<number[]>('pack.widths', [480, 960, 1920], someOf<number>(PACK_WIDTHS));
  const [formats, setFormats] = usePersisted<PackFormat[]>('pack.formats', [...PACK_FORMATS], someOf(PACK_FORMATS));
  const [quality, setQuality] = usePersisted('pack.quality', 75, numberIn(1, 100));
  const [path, setPath] = usePersisted('pack.path', '/images/', isText);
  const [shown, setShown] = usePersisted('pack.shown', '', isText);
  const [lazy, setLazy] = usePersisted('pack.lazy', true, isBool);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [copied, setCopied] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const busy = !!progress;
  const engine = useEngine(formats[0]!);
  useAnnounce(busy, ui.processing, items.some((i) => i.failed) ? ui.srErrors : items.some((i) => i.pack) ? ui.srDone : '');

  // New settings: the finished files no longer match. The code's own options only change the code.
  useEffect(() => { setItems((p) => p.map((i) => ({ ...i, pack: undefined, failed: false }))); }, [widths, formats, quality]);
  useEffect(() => () => abort.current?.abort(), []);

  const patch = (id: number, x: Partial<Item>) => setItems((p) => p.map((i) => (i.id === id ? { ...i, ...x } : i)));
  const add = (files: File[]) => {
    const fresh = files.map((file) => ({ id: ++seq, file, thumb: URL.createObjectURL(file) }));
    // File names depend on the whole list, so start over.
    setItems((p) => [...p.map((i) => ({ ...i, pack: undefined })), ...fresh]);
    for (const { id, file } of fresh) void isAnimated(file).then((moving) => moving && patch(id, { moving }), () => {});
  };
  const remove = (it: Item) => { URL.revokeObjectURL(it.thumb); setItems((p) => p.filter((i) => i.id !== it.id)); };
  const clear = () => { items.forEach((i) => URL.revokeObjectURL(i.thumb)); setItems([]); };
  const toggle = <T,>(all: readonly T[], on: T[], v: T) => (on.includes(v) ? (on.length > 1 ? on.filter((x) => x !== v) : on) : all.filter((x) => x === v || on.includes(x)));

  const run = async () => {
    const ac = abort.current = new AbortController();
    const names = uniqueNames(items.map((i) => webName(i.file.name)));
    const counts = items.map(() => ({ done: 0, total: widths.length * formats.length + 1 }));
    const show = () => setProgress({ done: counts.reduce((n, c) => n + c.done, 0), total: counts.reduce((n, c) => n + c.total, 0) });
    show();
    await Promise.all(items.map(async (it, i) => {
      try {
        const pack = await makeImagePack(it.file, { name: names[i]!, widths, formats, quality: quality / 100, signal: ac.signal, onFile: (done, total) => { counts[i] = { done, total }; show(); } });
        patch(it.id, { pack, failed: false });
      } catch (e) {
        if (isAbort(e)) return;
        console.error(e);
        patch(it.id, { failed: true });
      }
    }));
    abort.current = null;
    setProgress(null);
  };

  const done = items.filter((i) => i.pack);
  const shownWidth = +shown >= 1 ? Math.round(+shown) : undefined;
  const code = useMemo(() => done.map((i) => pictureHtml(i.pack!, { path, shownWidth, lazy })).join('\n\n'), [items, path, shownWidth, lazy]); // eslint-disable-line react-hooks/exhaustive-deps
  const copy = async () => { if (await copyText(code)) { setCopied(true); setTimeout(() => setCopied(false), 1500); } };
  const save = async () => {
    const files = await Promise.all(done.flatMap((i) => [...i.pack!.sources, i.pack!.fallback]).map(async (f) => ({ name: f.name, data: new Uint8Array(await f.blob.arrayBuffer()) })));
    saveBlob(makeZip([...files, { name: 'picture.html', data: new TextEncoder().encode(code + '\n') }]), done.length === 1 ? `${webName(done[0]!.file.name)}-images.zip` : 'images.zip');
  };

  if (!items.length) return <Dropzone onFiles={add} ui={ui} />;

  return (
    <div className="work">
      <div className="col">
        <ul className="files">
          {items.map((it) => {
            const made = it.pack && PACK_FORMATS.map((f) => ({ format: f, files: it.pack!.sources.filter((s) => s.format === f) })).filter((g) => g.files.length);
            const best = made?.[0]?.files;
            const range = best && [...new Set([best[0]!, best[best.length - 1]!].map((f) => formatBytes(f.blob.size)))].join(' – ');
            const natural = best?.[best.length - 1]!.width;
            return (
              <li className="file rp" key={it.id}>
                <div className="th checker"><img src={it.thumb} alt="" /></div>
                <div className="info">
                  <p className="name" title={it.file.name}>{it.file.name}</p>
                  <p className="meta">{it.failed ? <span className="bad">{ui.failed}</span> : <span>{range ? ui.rpVisitor.replace('{a}', formatBytes(it.file.size)).replace('{b}', range) : formatBytes(it.file.size)}</span>}</p>
                </div>
                {it.pack && <Check size={18} color="var(--ok)" aria-hidden />}
                {!busy && <button className="iconbtn" title={ui.remove} aria-label={`${ui.remove} ${it.file.name}`} onClick={() => remove(it)}><X size={18} /></button>}
                {made && (
                  <div className="rp-out">
                    {[...made.map((g) => ({ label: LABEL[g.format], files: g.files })), { label: ui.rpOld, files: [it.pack!.fallback] }].map((g) => (
                      <div key={g.label}>
                        <span>{g.label}</span>
                        {g.files.map((f) => (
                          <button key={f.name} type="button" className="szchip" title={f.name} aria-label={`${ui.download} ${f.name}`} onClick={() => saveBlob(f.blob, f.name)}>{f.width}×{f.height} · {formatBytes(f.blob.size)}</button>
                        ))}
                      </div>
                    ))}
                    {natural !== undefined && natural < Math.max(...widths) && <p className="hint">{ui.rpNoUpscale.replace('{w}', String(natural))}</p>}
                    {made.length === 2 && total(made[0]!.files) > total(made[1]!.files) && <p className="hint">{ui.rpBigger}</p>}
                  </div>
                )}
                {it.moving && <p className="hint rp-out">{ui.rpStill}</p>}
              </li>
            );
          })}
        </ul>
        {!busy && <Dropzone onFiles={add} ui={ui} compact />}
        {code && (
          <>
            <p className="sect-h">{ui.rpCode}</p>
            <div className="code rp-code">
              <pre tabIndex={0} aria-label={ui.rpCode}>{code}</pre>
              <button className="btn" onClick={copy}>{copied ? <Check size={14} /> : <Copy size={14} />}{copied ? ui.copied : ui.rpCopyAll}</button>
            </div>
            <p className="hint">{ui.rpAlt}</p>
          </>
        )}
      </div>

      <aside className="panel" aria-label={ui.settings}>
        <h2><SlidersHorizontal size={17} />{ui.settings}</h2>
        <fieldset className="rp-set" disabled={busy}>
          <div className="field">
            <span className="lbl" id="rpw">{ui.rpWidths}</span>
            <div className="szchips" role="group" aria-labelledby="rpw">
              {PACK_WIDTHS.map((w) => <button key={w} type="button" className={`szchip${widths.includes(w) ? ' on' : ''}`} aria-pressed={widths.includes(w)} onClick={() => setWidths(toggle(PACK_WIDTHS, widths, w))}>{w}</button>)}
            </div>
          </div>
          <div className="field">
            <div className="lbl"><span id="rpf">{ui.rpFormats}</span>{engine === 'loading' && <span className="engine"><Loader2 className="spin" size={14} />{ui.loadingEncoder}</span>}</div>
            <div className="szchips" role="group" aria-labelledby="rpf">
              {PACK_FORMATS.map((f) => <button key={f} type="button" className={`szchip${formats.includes(f) ? ' on' : ''}`} aria-pressed={formats.includes(f)} onClick={() => setFormats(toggle(PACK_FORMATS, formats, f))}>{LABEL[f]}</button>)}
            </div>
            {engine === 'error' && <p className="engine bad">{ui.engineError}</p>}
            <p className="hint">{ui.rpFallback}</p>
          </div>
          <div className="field">
            <label htmlFor="q">{ui.quality}<output>{quality}</output></label>
            <input id="q" type="range" min={1} max={100} value={quality} onChange={(e) => setQuality(+e.target.value)} />
          </div>
        </fieldset>
        {busy ? (
          <>
            <div className="runrow">
              <button className="btn primary wide" disabled><Loader2 className="spin" size={18} color="currentColor" />{ui.processing} {progress.done}/{progress.total}</button>
              <button className="btn" onClick={() => abort.current?.abort()} title={ui.cancel}><Square size={14} fill="currentColor" />{ui.cancel}</button>
            </div>
            <div className="bar-progress" role="progressbar" aria-label={ui.processing} aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.done}><i style={{ width: `${(progress.done / progress.total) * 100}%` }} /></div>
          </>
        ) : done.length < items.length && <button className="btn primary wide" onClick={run}><Play size={16} fill="currentColor" />{ui.rpRun}</button>}
        {done.length > 0 && !busy && <button className={`btn wide${done.length === items.length ? ' primary' : ''}`} onClick={save}><Download size={17} />{ui.downloadAll}</button>}
        {done.length > 0 && (
          <>
            <h2>{ui.rpCode}</h2>
            <div className="field">
              <label htmlFor="rpp">{ui.rpPath}</label>
              <input id="rpp" className="text" type="text" value={path} spellCheck={false} autoCapitalize="off" onChange={(e) => setPath(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="rps">{ui.rpShown} ({ui.px})</label>
              <input id="rps" className="text" type="number" min={1} inputMode="numeric" value={shown} placeholder="100%" onChange={(e) => setShown(e.target.value)} />
              <p className="hint">{ui.rpShownHint}</p>
            </div>
            <label className="check"><input type="checkbox" checked={lazy} onChange={(e) => setLazy(e.target.checked)} />{ui.rpLazy}</label>
            <p className="hint">{ui.rpLazyHint}</p>
          </>
        )}
        <button className="btn ghost" disabled={busy} onClick={clear}><Trash2 size={16} />{ui.clear}</button>
        <p className="priv"><ShieldCheck size={16} />{ui.privacyNote}</p>
      </aside>
    </div>
  );
}
