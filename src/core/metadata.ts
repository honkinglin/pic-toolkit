/**
 * Read and remove photo metadata (EXIF incl. GPS, XMP, IPTC, comments, embedded extra images) without
 * re-encoding: the image data is copied byte for byte, so quality and file size are untouched.
 *
 * JPEG, PNG and WebP: metadata segments/chunks are dropped. HEIC and AVIF: the Exif/XMP items are zeroed
 * and their type renamed, so the file structure (offsets) stays valid. The color profile is kept, and a
 * non-default EXIF orientation is written back as a tiny EXIF block holding nothing else, so photos stay upright.
 */

export type MetaFormat = 'jpeg' | 'png' | 'webp' | 'heic' | 'avif' | 'other';

export interface ExifInfo {
  make?: string;
  model?: string;
  lens?: string;
  software?: string;
  /** "YYYY:MM:DD HH:MM:SS" as stored (original capture time if present). */
  taken?: string;
  artist?: string;
  copyright?: string;
  owner?: string;
  serial?: string;
  /** e.g. "1/120 s · f/1.8 · ISO 100 · 26 mm" */
  exposure?: string;
  gps?: { lat: number; lon: number; alt?: number };
  orientation?: number;
  /** A thumbnail is embedded (it may still show the original, uncropped photo). */
  thumbnail: boolean;
  /** Number of EXIF tags found. */
  tags: number;
}

export interface MetaReport {
  format: MetaFormat;
  exif?: ExifInfo;
  xmp: boolean;
  iptc: boolean;
  comment?: string;
  /** PNG text keywords (tEXt/iTXt/zTXt), e.g. "Software", "Comment". */
  text: string[];
  /** Extra images: MPF (depth maps, gain maps) or data after the end of the image. */
  extra: boolean;
  /** Other vendor metadata segments (maker notes, Ducky, timestamps…). */
  other: boolean;
  icc: boolean;
  /** EXIF orientation (1–8), kept when stripping. */
  orientation?: number;
  /** Bytes that stripping removes (approximate for HEIC/AVIF, where they are zeroed). */
  bytes: number;
}

/** Anything worth removing? (The color profile alone is not.) */
export const hasMetadata = (r: MetaReport) => !!(r.exif || r.xmp || r.iptc || r.comment || r.text.length || r.extra || r.other);

// ---------- byte helpers ----------
const ascii = (b: Uint8Array, s: number, n: number) => {
  let out = '';
  for (let i = s; i < s + n && i < b.length; i++) out += String.fromCharCode(b[i]!);
  return out;
};
const be16 = (b: Uint8Array, o: number) => ((b[o]! << 8) | b[o + 1]!) >>> 0;
const be32 = (b: Uint8Array, o: number) => ((b[o]! << 24) | (b[o + 1]! << 16) | (b[o + 2]! << 8) | b[o + 3]!) >>> 0;
const le32 = (b: Uint8Array, o: number) => (b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16) | (b[o + 3]! << 24)) >>> 0;
const startsWith = (b: Uint8Array, o: number, s: string) => ascii(b, o, s.length) === s;
const utf8 = (b: Uint8Array) => new TextDecoder('utf-8', { fatal: false }).decode(b);
const cleanText = (s: string) => s.replace(/\0+$/, '').replace(/[\0-\x08\x0b\x0c\x0e-\x1f]/g, '').trim();

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

// ---------- TIFF / EXIF ----------
const TYPE_SIZE: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8 };

/** Parse a TIFF structure (EXIF payload) that starts at `t` and ends before `end`. */
export function parseTiff(b: Uint8Array, t = 0, end = b.length): ExifInfo | undefined {
  if (t + 8 > end) return;
  const le = b[t] === 0x49 && b[t + 1] === 0x49;
  if (!le && !(b[t] === 0x4d && b[t + 1] === 0x4d)) return;
  const u16 = (o: number) => (o < t || o + 2 > end ? 0 : le ? b[o]! | (b[o + 1]! << 8) : be16(b, o));
  const u32 = (o: number) => (o < t || o + 4 > end ? 0 : le ? le32(b, o) : be32(b, o));
  if (u16(t + 2) !== 42) return;

  interface Entry { type: number; count: number; at: number }
  const seen = new Set<number>();
  let tags = 0;
  const readIfd = (rel: number): { map: Map<number, Entry>; next: number } => {
    const map = new Map<number, Entry>();
    const ifd = t + rel;
    if (!rel || seen.has(ifd) || ifd + 2 > end) return { map, next: 0 };
    seen.add(ifd);
    const n = Math.min(u16(ifd), 1000);
    for (let i = 0; i < n; i++) {
      const e = ifd + 2 + i * 12;
      if (e + 12 > end) break;
      const type = u16(e + 2), count = u32(e + 4);
      const size = (TYPE_SIZE[type] ?? 1) * count;
      map.set(u16(e), { type, count, at: size <= 4 ? e + 8 : t + u32(e + 8) });
      tags++;
    }
    return { map, next: u32(ifd + 2 + n * 12) };
  };
  const str = (m: Map<number, Entry>, tag: number) => {
    const v = m.get(tag);
    if (!v || v.at + v.count > end) return undefined;
    const s = v.type === 2 ? cleanText(utf8(b.subarray(v.at, v.at + v.count))) : '';
    return s || undefined;
  };
  const num = (m: Map<number, Entry>, tag: number, i = 0): number | undefined => {
    const v = m.get(tag);
    if (!v || i >= v.count) return undefined;
    const sz = TYPE_SIZE[v.type] ?? 1, o = v.at + i * sz;
    if (o + sz > end) return undefined;
    switch (v.type) {
      case 1: case 7: return b[o]!;
      case 3: return u16(o);
      case 4: return u32(o);
      case 9: return u32(o) | 0;
      case 5: { const d = u32(o + 4); return d ? u32(o) / d : undefined; }
      case 10: { const d = u32(o + 4) | 0; return d ? (u32(o) | 0) / d : undefined; }
      default: return undefined;
    }
  };

  const ifd0 = readIfd(u32(t + 4));
  const m0 = ifd0.map;
  const ex = readIfd(num(m0, 0x8769) ?? 0).map;
  const gp = readIfd(num(m0, 0x8825) ?? 0).map;
  const thumbnail = !!ifd0.next && readIfd(ifd0.next).map.size > 0;

  const info: ExifInfo = { thumbnail, tags };
  info.make = str(m0, 0x010f);
  info.model = str(m0, 0x0110);
  info.software = str(m0, 0x0131);
  info.taken = str(ex, 0x9003) ?? str(ex, 0x9004) ?? str(m0, 0x0132);
  info.artist = str(m0, 0x013b);
  info.copyright = str(m0, 0x8298);
  info.lens = str(ex, 0xa434);
  info.owner = str(ex, 0xa430);
  info.serial = str(ex, 0xa431);
  const o = num(m0, 0x0112);
  if (o && o >= 1 && o <= 8) info.orientation = o;

  const parts: string[] = [];
  const et = num(ex, 0x829a), fn = num(ex, 0x829d), iso = num(ex, 0x8827), fl = num(ex, 0x920a);
  if (et) parts.push(et < 1 ? `1/${Math.round(1 / et)} s` : `${+et.toFixed(1)} s`);
  if (fn) parts.push(`f/${+fn.toFixed(1)}`);
  if (iso) parts.push(`ISO ${iso}`);
  if (fl) parts.push(`${+fl.toFixed(1)} mm`);
  if (parts.length) info.exposure = parts.join(' · ');

  const dms = (tag: number) => {
    const d = num(gp, tag, 0), mi = num(gp, tag, 1) ?? 0, s = num(gp, tag, 2) ?? 0;
    return d === undefined ? undefined : d + mi / 60 + s / 3600;
  };
  const lat = dms(2), lon = dms(4);
  if (lat !== undefined && lon !== undefined && (lat || lon) && lat <= 90 && lon <= 180) {
    const latRef = str(gp, 1), lonRef = str(gp, 3);
    info.gps = { lat: latRef === 'S' ? -lat : lat, lon: lonRef === 'W' ? -lon : lon };
    const alt = num(gp, 6);
    if (alt !== undefined) info.gps.alt = num(gp, 5) === 1 ? -alt : alt;
  }
  for (const k of Object.keys(info) as (keyof ExifInfo)[]) if (info[k] === undefined) delete info[k];
  return info;
}

/** A TIFF block holding only the Orientation tag (big-endian). */
export function orientationTiff(orientation: number): Uint8Array {
  return new Uint8Array([
    0x4d, 0x4d, 0, 42, 0, 0, 0, 8, // header, IFD0 at 8
    0, 1, // one entry
    0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, // Orientation SHORT 1 = value
    0, 0, 0, 0, // no next IFD
  ]);
}
const EXIF_ID = [0x45, 0x78, 0x69, 0x66, 0, 0]; // "Exif\0\0"

const emptyReport = (format: MetaFormat): MetaReport => ({ format, xmp: false, iptc: false, text: [], extra: false, other: false, icc: false, bytes: 0 });

// ---------- JPEG ----------
interface Seg { marker: number; start: number; end: number }

function walkJpeg(b: Uint8Array): { segs: Seg[]; sos: number; eoi: number } | null {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  const segs: Seg[] = [];
  let p = 2;
  for (;;) {
    if (p + 4 > b.length || b[p] !== 0xff) return null;
    const m = b[p + 1]!;
    if (m === 0xff) { p++; continue; }
    if (m === 0xda) break;
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { p += 2; continue; }
    const end = p + 2 + be16(b, p + 2);
    if (end > b.length) return null;
    segs.push({ marker: m, start: p, end });
    p = end;
  }
  const sos = p;
  // Scan the entropy-coded data: FF00 and RSTn are data; any other marker either ends the image (EOI)
  // or is a segment between progressive scans, which carries a length.
  p = sos + 2 + be16(b, sos + 2);
  while (p + 1 < b.length) {
    if (b[p] !== 0xff) { p++; continue; }
    const m = b[p + 1]!;
    if (m === 0x00 || m === 0xff || (m >= 0xd0 && m <= 0xd7)) { p += m === 0xff ? 1 : 2; continue; }
    if (m === 0xd9) return { segs, sos, eoi: p + 2 };
    if (p + 4 > b.length) break;
    p += 2 + be16(b, p + 2);
  }
  return { segs, sos, eoi: b.length };
}

type JpegKind = 'exif' | 'xmp' | 'iptc' | 'comment' | 'icc' | 'mpf' | 'keep' | 'other';
function jpegKind(b: Uint8Array, s: Seg): JpegKind {
  const d = s.start + 4;
  if (s.marker === 0xfe) return 'comment';
  if (s.marker === 0xe0 || s.marker === 0xee) return 'keep'; // JFIF, Adobe (needed for color decoding)
  if (s.marker === 0xe1) return startsWith(b, d, 'Exif\0') ? 'exif' : startsWith(b, d, 'http://ns.adobe.com/') ? 'xmp' : 'other';
  if (s.marker === 0xe2) return startsWith(b, d, 'ICC_PROFILE\0') ? 'icc' : startsWith(b, d, 'MPF\0') ? 'mpf' : 'other';
  if (s.marker === 0xed) return 'iptc';
  if (s.marker >= 0xe3 && s.marker <= 0xef) return 'other';
  return 'keep';
}

function readJpeg(b: Uint8Array): MetaReport | null {
  const j = walkJpeg(b);
  if (!j) return null;
  const r = emptyReport('jpeg');
  for (const s of j.segs) {
    const k = jpegKind(b, s);
    if (k === 'keep') continue;
    if (k === 'icc') { r.icc = true; continue; }
    r.bytes += s.end - s.start;
    if (k === 'exif') r.exif ??= parseTiff(b, s.start + 10, s.end) ?? { thumbnail: false, tags: 0 };
    else if (k === 'xmp') r.xmp = true;
    else if (k === 'iptc') r.iptc = true;
    else if (k === 'mpf') r.extra = true;
    else if (k === 'comment') r.comment = cleanText(utf8(b.subarray(s.start + 4, s.end))).slice(0, 300) || r.comment;
    else r.other = true;
  }
  if (b.length - j.eoi > 16) { r.extra = true; r.bytes += b.length - j.eoi; }
  return r;
}

function stripJpeg(b: Uint8Array, orientation: number): Uint8Array {
  const j = walkJpeg(b)!;
  const parts: Uint8Array[] = [b.subarray(0, 2)];
  let exifAdded = orientation === 1;
  const addExif = () => {
    const tiff = orientationTiff(orientation);
    const len = 2 + EXIF_ID.length + tiff.length;
    parts.push(new Uint8Array([0xff, 0xe1, len >> 8, len & 0xff, ...EXIF_ID]), tiff);
    exifAdded = true;
  };
  for (const s of j.segs) {
    const k = jpegKind(b, s);
    if (k !== 'keep' && k !== 'icc') continue;
    if (!exifAdded && s.marker !== 0xe0) addExif(); // EXIF goes right after JFIF
    parts.push(b.subarray(s.start, s.end));
  }
  if (!exifAdded) addExif();
  parts.push(b.subarray(j.sos, j.eoi));
  return concat(parts);
}

// ---------- PNG ----------
const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
let crcTable: Uint32Array | undefined;
function crc32(b: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = crcTable[(c ^ b[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

interface Chunk { type: string; start: number; data: number; end: number }
function walkPng(b: Uint8Array): { chunks: Chunk[]; end: number } | null {
  if (!PNG_SIG.every((v, i) => b[i] === v)) return null;
  const chunks: Chunk[] = [];
  let p = 8;
  while (p + 12 <= b.length) {
    const len = be32(b, p), type = ascii(b, p + 4, 4), end = p + 12 + len;
    if (end > b.length) return null;
    chunks.push({ type, start: p, data: p + 8, end });
    p = end;
    if (type === 'IEND') break;
  }
  return { chunks, end: p };
}
const PNG_META = new Set(['tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME']);

function readPng(b: Uint8Array): MetaReport | null {
  const w = walkPng(b);
  if (!w) return null;
  const r = emptyReport('png');
  for (const c of w.chunks) {
    if (c.type === 'iCCP') r.icc = true;
    if (!PNG_META.has(c.type)) continue;
    r.bytes += c.end - c.start;
    if (c.type === 'eXIf') r.exif = parseTiff(b, c.data, c.end - 4) ?? { thumbnail: false, tags: 0 };
    else if (c.type === 'tIME') r.other = true;
    else {
      let k = c.data;
      while (k < c.end - 4 && b[k] !== 0) k++;
      const key = ascii(b, c.data, k - c.data);
      if (key === 'XML:com.adobe.xmp') r.xmp = true;
      else if (!r.text.includes(key)) r.text.push(key);
    }
  }
  if (b.length - w.end > 16) { r.extra = true; r.bytes += b.length - w.end; }
  return r;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const v = new DataView(out.buffer);
  v.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  v.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

function stripPng(b: Uint8Array, orientation: number): Uint8Array {
  const w = walkPng(b)!;
  const parts: Uint8Array[] = [b.subarray(0, 8)];
  for (const c of w.chunks) {
    if (c.type === 'IDAT' && orientation !== 1 && !parts.some((p) => ascii(p, 4, 4) === 'eXIf')) {
      parts.push(pngChunk('eXIf', orientationTiff(orientation))); // eXIf must come before IDAT
    }
    if (!PNG_META.has(c.type)) parts.push(b.subarray(c.start, c.end));
  }
  return concat(parts);
}

// ---------- WebP ----------
function walkWebp(b: Uint8Array): Chunk[] | null {
  if (!startsWith(b, 0, 'RIFF') || !startsWith(b, 8, 'WEBP')) return null;
  const end = Math.min(b.length, 8 + le32(b, 4));
  const chunks: Chunk[] = [];
  let p = 12;
  while (p + 8 <= end) {
    const len = le32(b, p + 4), next = p + 8 + len + (len & 1);
    if (p + 8 + len > b.length) return null;
    chunks.push({ type: ascii(b, p, 4), start: p, data: p + 8, end: Math.min(next, b.length) });
    p = next;
  }
  return chunks;
}

function readWebp(b: Uint8Array): MetaReport | null {
  const chunks = walkWebp(b);
  if (!chunks) return null;
  const r = emptyReport('webp');
  for (const c of chunks) {
    if (c.type === 'ICCP') r.icc = true;
    if (c.type === 'EXIF') {
      const t = startsWith(b, c.data, 'Exif\0\0') ? c.data + 6 : c.data;
      r.exif = parseTiff(b, t, c.end) ?? { thumbnail: false, tags: 0 };
      r.bytes += c.end - c.start;
    } else if (c.type === 'XMP ') { r.xmp = true; r.bytes += c.end - c.start; }
  }
  return r;
}

function stripWebp(b: Uint8Array, orientation: number): Uint8Array {
  const chunks = walkWebp(b)!;
  const parts: Uint8Array[] = [];
  for (const c of chunks) {
    if (c.type === 'XMP ' || c.type === 'EXIF') continue;
    let chunk = b.subarray(c.start, c.end);
    if (c.type === 'VP8X') {
      chunk = chunk.slice();
      chunk[8] = (chunk[8]! & ~0x0c) | (orientation !== 1 ? 0x08 : 0); // XMP 0x04, EXIF 0x08 flags
    }
    parts.push(chunk);
  }
  if (orientation !== 1 && chunks.some((c) => c.type === 'VP8X')) {
    const tiff = orientationTiff(orientation); // 26 bytes, even
    const head = new Uint8Array(8);
    head.set([0x45, 0x58, 0x49, 0x46]); // "EXIF"
    new DataView(head.buffer).setUint32(4, tiff.length, true);
    parts.push(head, tiff);
  }
  const body = concat(parts);
  const out = new Uint8Array(12 + body.length);
  out.set(b.subarray(0, 12));
  new DataView(out.buffer).setUint32(4, 4 + body.length, true);
  out.set(body, 12);
  return out;
}

// ---------- HEIC / AVIF (ISO-BMFF) ----------
interface Box { type: string; start: number; body: number; end: number }
function boxes(b: Uint8Array, from: number, to: number): Box[] {
  const out: Box[] = [];
  let p = from;
  while (p + 8 <= to) {
    let size = be32(b, p), head = 8;
    if (size === 1) { if (p + 16 > to) break; size = be32(b, p + 8) * 2 ** 32 + be32(b, p + 12); head = 16; }
    else if (size === 0) size = to - p;
    if (size < head || p + size > to) break;
    out.push({ type: ascii(b, p + 4, 4), start: p, body: p + head, end: p + size });
    p += size;
  }
  return out;
}

interface BmffItem { kind: 'exif' | 'xmp'; typeAt: number; extents: [number, number][] }

function bmffItems(b: Uint8Array): { format: MetaFormat; items: BmffItem[] } | null {
  const top = boxes(b, 0, b.length);
  const ftyp = top[0]?.type === 'ftyp' ? top[0] : undefined;
  if (!ftyp) return null;
  const brands = ascii(b, ftyp.body, ftyp.end - ftyp.body);
  const format: MetaFormat = /avi[fs]/.test(brands) ? 'avif' : /hei[cx]|hev[cx]|mif1|msf1/.test(brands) ? 'heic' : 'other';
  if (format === 'other') return null;
  const meta = top.find((x) => x.type === 'meta');
  if (!meta) return { format, items: [] };
  const kids = boxes(b, meta.body + 4, meta.end);
  const iinf = kids.find((x) => x.type === 'iinf'), iloc = kids.find((x) => x.type === 'iloc'), idat = kids.find((x) => x.type === 'idat');
  if (!iinf || !iloc) return { format, items: [] };

  const found = new Map<number, { kind: 'exif' | 'xmp'; typeAt: number }>();
  const v = b[iinf.body]!;
  for (const infe of boxes(b, iinf.body + 4 + (v === 0 ? 2 : 4), iinf.end)) {
    if (infe.type !== 'infe') continue;
    const ver = b[infe.body]!;
    if (ver < 2) continue;
    let p = infe.body + 4;
    const id = ver === 2 ? be16(b, p) : be32(b, p);
    p += (ver === 2 ? 2 : 4) + 2;
    const typeAt = p, type = ascii(b, p, 4);
    p += 4;
    while (p < infe.end && b[p] !== 0) p++; // item_name
    p++;
    if (type === 'Exif') found.set(id, { kind: 'exif', typeAt });
    else if (type === 'mime') {
      let q = p;
      while (q < infe.end && b[q] !== 0) q++;
      if (/xmp|rdf\+xml/i.test(ascii(b, p, q - p))) found.set(id, { kind: 'xmp', typeAt });
    }
  }

  const items: BmffItem[] = [];
  const lv = b[iloc.body]!;
  let p = iloc.body + 4;
  const s1 = b[p]!, s2 = b[p + 1]!;
  const offSize = s1 >> 4, lenSize = s1 & 15, baseSize = s2 >> 4, idxSize = lv === 1 || lv === 2 ? s2 & 15 : 0;
  p += 2;
  const read = (n: number) => { let x = 0; for (let i = 0; i < n; i++) x = x * 256 + b[p + i]!; p += n; return x; };
  const count = read(lv < 2 ? 2 : 4);
  for (let i = 0; i < count && p < iloc.end; i++) {
    const id = read(lv < 2 ? 2 : 4);
    const method = lv === 1 || lv === 2 ? read(2) & 15 : 0;
    read(2); // data_reference_index
    const base = read(baseSize);
    const n = read(2);
    const extents: [number, number][] = [];
    for (let e = 0; e < n; e++) {
      read(idxSize);
      const off = read(offSize), len = read(lenSize);
      const abs = base + off + (method === 1 && idat ? idat.body : 0);
      if (method <= 1 && abs + len <= b.length) extents.push([abs, len]);
    }
    const f = found.get(id);
    if (f && extents.length) items.push({ ...f, extents });
  }
  return { format, items };
}

function readBmff(b: Uint8Array): MetaReport | null {
  const x = bmffItems(b);
  if (!x) return null;
  const r = emptyReport(x.format);
  for (const it of x.items) {
    r.bytes += it.extents.reduce((n, [, l]) => n + l, 0);
    if (it.kind === 'xmp') { r.xmp = true; continue; }
    const [s, l] = it.extents[0]!;
    const t = s + 4 + be32(b, s); // payload starts with the offset to the TIFF header
    r.exif = (t < s + l ? parseTiff(b, t, s + l) : undefined) ?? { thumbnail: false, tags: 0 };
  }
  return r;
}

function stripBmff(b: Uint8Array): Uint8Array {
  const out = b.slice();
  for (const it of bmffItems(b)!.items) {
    for (const [s, l] of it.extents) out.fill(0, s, s + l);
    out.set([0x66, 0x72, 0x65, 0x65], it.typeAt); // item type → "free": readers ignore unknown items
  }
  return out;
}

// ---------- public API ----------
export function readMetadata(b: Uint8Array): MetaReport {
  let r: MetaReport;
  try {
    r = readJpeg(b) ?? readPng(b) ?? readWebp(b) ?? readBmff(b) ?? emptyReport('other');
  } catch {
    return emptyReport('other');
  }
  // An EXIF block holding only the orientation (what stripping leaves behind) is not private data.
  if (r.exif && r.exif.tags <= (r.exif.orientation ? 1 : 0) && !r.exif.thumbnail) {
    r.orientation = r.exif.orientation;
    delete r.exif;
  } else r.orientation = r.exif?.orientation;
  if (!hasMetadata(r)) r.bytes = 0;
  return r;
}

/**
 * Remove metadata losslessly. Returns null for formats it cannot handle (GIF, BMP, SVG…, which carry
 * no camera metadata anyway) or a corrupt file.
 */
export function stripMetadata(b: Uint8Array): Uint8Array | null {
  const r = readMetadata(b);
  const o = r.orientation ?? 1;
  try {
    switch (r.format) {
      case 'jpeg': return stripJpeg(b, o);
      case 'png': return stripPng(b, o);
      case 'webp': return stripWebp(b, o);
      case 'heic': case 'avif': return stripBmff(b);
      default: return null;
    }
  } catch {
    return null;
  }
}
