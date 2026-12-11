import { zipSync } from 'fflate';

export interface ZipFile {
  name: string;
  data: Uint8Array;
}

export function makeZip(files: ZipFile[]): Blob {
  const map: Record<string, Uint8Array> = {};
  for (const f of files) map[f.name] = f.data;
  // PNG/ICO are already compressed: store only.
  const out = zipSync(map, { level: 0 });
  return new Blob([out as BlobPart], { type: 'application/zip' });
}
