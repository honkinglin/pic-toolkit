export interface IcoEntry {
  /** Pixel size (square), 1–256. */
  size: number;
  /** PNG-encoded image bytes. */
  data: Uint8Array;
}

/** Build a multi-resolution .ico container from PNG payloads (Vista+ PNG-in-ICO). */
export function buildIco(entries: IcoEntry[]): Blob {
  if (entries.length === 0) throw new Error('ICO needs at least one image');
  const headerSize = 6 + 16 * entries.length;
  const total = headerSize + entries.reduce((n, e) => n + e.data.length, 0);
  const buf = new ArrayBuffer(total);
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);
  view.setUint16(0, 0, true); // reserved
  view.setUint16(2, 1, true); // type: icon
  view.setUint16(4, entries.length, true);
  let offset = headerSize;
  entries.forEach((e, i) => {
    const p = 6 + i * 16;
    view.setUint8(p, e.size >= 256 ? 0 : e.size);
    view.setUint8(p + 1, e.size >= 256 ? 0 : e.size);
    view.setUint8(p + 2, 0); // palette
    view.setUint8(p + 3, 0); // reserved
    view.setUint16(p + 4, 1, true); // planes
    view.setUint16(p + 6, 32, true); // bpp
    view.setUint32(p + 8, e.data.length, true);
    view.setUint32(p + 12, offset, true);
    bytes.set(e.data, offset);
    offset += e.data.length;
  });
  return new Blob([buf], { type: 'image/x-icon' });
}
