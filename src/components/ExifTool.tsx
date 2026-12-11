import { useEffect, useState } from 'react';
import { Check, ChevronDown, Download, Eraser, ImageOff, MapPin, ShieldCheck, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { formatBytes, hasMetadata, heicToJpeg, isHeic, makeZip, readMetadata, stripMetadata, type MetaReport } from '@core';
import Dropzone from './Dropzone';
import { saveBlob } from '../lib/download';
import type { Dict } from '../i18n';

interface Item { id: number; file: File; thumb?: string; report?: MetaReport; out?: Blob; open?: boolean }
let seq = 0;

const MIME: Partial<Record<MetaReport['format'], string>> = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', avif: 'image/avif' };
const fmtDeg = (v: number, pos: string, neg: string) => `${Math.abs(v).toFixed(5)}° ${v >= 0 ? pos : neg}`;

/** Human-readable findings, most sensitive first. */
function findings(r: MetaReport, ui: Dict['ui']): { key: string; label: string; value?: string; danger?: boolean }[] {
  const e = r.exif;
  const out: { key: string; label: string; value?: string; danger?: boolean }[] = [];
  if (e?.gps) {
    const alt = e.gps.alt !== undefined ? ` · ${Math.round(e.gps.alt)} m` : '';
    out.push({ key: 'gps', label: ui.exLocation, value: `${fmtDeg(e.gps.lat, 'N', 'S')}, ${fmtDeg(e.gps.lon, 'E', 'W')}${alt}`, danger: true });
  }
  if (e?.taken) out.push({ key: 'taken', label: ui.exTaken, value: e.taken.replace(/^(\d{4}):(\d\d):(\d\d)/, '$1-$2-$3') });
  const cam = [e?.make, e?.model && e.make && e.model.startsWith(e.make) ? e.model.slice(e.make.length).trim() : e?.model].filter(Boolean).join(' ');
  if (cam) out.push({ key: 'camera', label: ui.exCamera, value: cam });
  if (e?.lens) out.push({ key: 'lens', label: ui.exLens, value: e.lens });
  if (e?.exposure) out.push({ key: 'exposure', label: ui.exExposure, value: e.exposure });
  const who = [e?.owner, e?.artist, e?.copyright].filter(Boolean).join(' · ');
  if (who) out.push({ key: 'who', label: ui.exPerson, value: who, danger: true });
  if (e?.serial) out.push({ key: 'serial', label: ui.exSerial, value: e.serial, danger: true });
  if (e?.software) out.push({ key: 'software', label: ui.exSoftware, value: e.software });
  if (e?.thumbnail) out.push({ key: 'thumb', label: ui.exThumb });
  if (r.extra) out.push({ key: 'extra', label: ui.exExtra });
  if (r.comment) out.push({ key: 'comment', label: ui.exComment, value: r.comment });
  if (r.text.length) out.push({ key: 'text', label: ui.exText, value: r.text.join(', ') });
  if (r.xmp || r.iptc) out.push({ key: 'xmp', label: ui.exXmp, value: [r.xmp && 'XMP', r.iptc && 'IPTC'].filter(Boolean).join(' · ') });
  if (e && !out.some((f) => ['gps', 'taken', 'camera', 'lens', 'exposure', 'who', 'serial', 'software', 'thumb'].includes(f.key))) {
    out.push({ key: 'exif', label: ui.exOther, value: `EXIF · ${e.tags}` });
  } else if (r.other) out.push({ key: 'other', label: ui.exOther });
  return out;
}

export default function ExifTool({ ui }: { ui: Dict['ui'] }) {
  const [items, setItems] = useState<Item[]>([]);
  const patch = (id: number, x: Partial<Item>) => setItems((p) => p.map((i) => (i.id === id ? { ...i, ...x } : i)));

  const add = (files: File[]) => {
    const fresh = files.map((file) => ({ id: ++seq, file }));
    setItems((p) => [...p, ...fresh]);
    for (const it of fresh) {
      void (async () => {
        const report = readMetadata(new Uint8Array(await it.file.arrayBuffer()));
        // Browsers other than Safari cannot show HEIC: decode a preview (the file itself stays untouched).
        const thumbSrc = (await isHeic(it.file)) ? await heicToJpeg(it.file, 0.7).catch(() => null) : it.file;
        patch(it.id, { report, thumb: thumbSrc ? URL.createObjectURL(thumbSrc) : undefined, open: hasMetadata(report) && fresh.length === 1 });
      })();
    }
  };
  const remove = (id: number) => setItems((p) => { const it = p.find((i) => i.id === id); if (it?.thumb) URL.revokeObjectURL(it.thumb); return p.filter((i) => i.id !== id); });
  const clear = () => { items.forEach((i) => i.thumb && URL.revokeObjectURL(i.thumb)); setItems([]); };
  useEffect(() => () => items.forEach((i) => i.thumb && URL.revokeObjectURL(i.thumb)), []); // eslint-disable-line

  const clean = async () => {
    for (const it of items) {
      if (it.out || !it.report || !hasMetadata(it.report)) continue;
      const data = stripMetadata(new Uint8Array(await it.file.arrayBuffer()));
      if (data) patch(it.id, { out: new Blob([data as BlobPart], { type: it.file.type || MIME[it.report.format] || 'application/octet-stream' }), open: false });
    }
  };

  const outputs = items.filter((i) => i.out);
  const downloadAll = async () => {
    const used = new Set<string>();
    const files = await Promise.all(outputs.map(async (i) => {
      let name = i.file.name, n = 1;
      while (used.has(name)) name = i.file.name.replace(/(\.[^.]+)?$/, `-${++n}$1`);
      used.add(name);
      return { name, data: new Uint8Array(await i.out!.arrayBuffer()) };
    }));
    saveBlob(makeZip(files), 'pic-toolkit-clean.zip');
  };

  if (!items.length) return <Dropzone onFiles={add} ui={ui} raw />;

  const pending = items.filter((i) => i.report && hasMetadata(i.report) && !i.out).length;
  const located = items.filter((i) => i.report?.exif?.gps && !i.out).length;

  return (
    <div className="work">
      <div className="col">
        {located > 0 && <p className="ex-alert" role="status"><MapPin size={16} />{ui.exGpsAlert.replace('{n}', String(located))}</p>}
        <ul className="files">
          {items.map((it) => {
            const r = it.report;
            const list = r ? findings(r, ui) : [];
            const clean = r && !hasMetadata(r);
            return (
              <li className="file ex-file" key={it.id}>
                <div className="ex-row">
                  <div className="th checker">{it.thumb ? <img src={it.thumb} alt="" /> : <ImageOff size={18} />}</div>
                  <div className="info">
                    <p className="name" title={it.file.name}>{it.file.name}</p>
                    <p className="meta">
                      <span>{formatBytes(it.file.size)}</span>
                      {!r ? <span>{ui.processing}</span>
                        : it.out ? <><b className="ok">{ui.exCleaned}</b><span>−{formatBytes(Math.max(0, it.file.size - it.out.size) || r.bytes)}</span></>
                        : r.format === 'other' ? <span>{ui.exUnsupported}</span>
                        : clean ? <b className="ok">{ui.exNone}</b>
                        : <>
                          {r.exif?.gps && <span className="ex-tag danger"><MapPin size={12} />{ui.exLocation}</span>}
                          <span>{ui.exFound.replace('{n}', String(list.length))}</span>
                        </>}
                    </p>
                  </div>
                  {list.length > 0 && !it.out && (
                    <button className="iconbtn" aria-expanded={!!it.open} title={ui.exDetails} aria-label={ui.exDetails} onClick={() => patch(it.id, { open: !it.open })}>
                      <ChevronDown size={18} style={{ transform: it.open ? 'rotate(180deg)' : undefined }} />
                    </button>
                  )}
                  {it.out && <>
                    <Check size={18} color="var(--ok)" aria-hidden />
                    <button className="iconbtn" title={ui.download} aria-label={ui.download} onClick={() => saveBlob(it.out!, it.file.name)}><Download size={18} /></button>
                  </>}
                  <button className="iconbtn" title={ui.remove} aria-label={ui.remove} onClick={() => remove(it.id)}><X size={18} /></button>
                </div>
                {it.open && !it.out && list.length > 0 && (
                  <dl className="ex-list">
                    {list.map((f) => (
                      <div key={f.key} className={f.danger ? 'danger' : undefined}><dt>{f.label}</dt><dd>{f.value ?? '✓'}</dd></div>
                    ))}
                  </dl>
                )}
              </li>
            );
          })}
        </ul>
        <Dropzone onFiles={add} ui={ui} compact raw />
      </div>

      <aside className="panel" aria-label={ui.settings}>
        <h2><SlidersHorizontal size={17} />{ui.exWhat}</h2>
        <div className="ex-explain">
          <p><b>{ui.exRemoves}</b>{ui.exRemovesList}</p>
          <p><b>{ui.exKeeps}</b>{ui.exKeepsList}</p>
        </div>
        <button className="btn primary wide" disabled={!pending} onClick={() => void clean()}>
          <Eraser size={17} />{pending ? ui.exClean.replace('{n}', String(pending)) : ui.exNothing}
        </button>
        {outputs.length > 1 && <button className="btn wide" onClick={() => void downloadAll()}><Download size={17} />{ui.downloadAll}</button>}
        {outputs.length === 1 && <button className="btn wide" onClick={() => saveBlob(outputs[0]!.out!, outputs[0]!.file.name)}><Download size={17} />{ui.download}</button>}
        <button className="btn ghost" onClick={clear}><Trash2 size={16} />{ui.clear}</button>
        <p className="priv"><ShieldCheck size={16} />{ui.privacyNote}</p>
      </aside>
    </div>
  );
}
