import { describe, expect, it } from 'vitest';
import { dropFiles } from '../src/lib/dropFiles';

// Minimal stand-ins for the browser's FileSystemEntry API.
const file = (name: string) => ({ name, isFile: true, isDirectory: false, file: (ok: (f: File) => void) => ok(new File(['x'], name)) });
const dir = (name: string, children: unknown[]) => ({
  name, isFile: false, isDirectory: true,
  createReader() {
    // Like Chrome: entries come in batches (here 2), then an empty batch.
    const left = [...children];
    return { readEntries: (ok: (b: unknown[]) => void) => ok(left.splice(0, 2)) };
  },
});
const drop = (entries: unknown[], files: File[] = []) =>
  ({ items: entries.map((e) => ({ webkitGetAsEntry: () => e })), files }) as unknown as DataTransfer;

describe('dropping folders', () => {
  it('reads folders recursively, in natural name order, skipping hidden files', async () => {
    const dt = drop([dir('trip', [file('img10.jpg'), file('.DS_Store'), file('img2.jpg'), dir('day 1', [file('a.png')]), file('img1.jpg')])]);
    expect((await dropFiles(dt)).map((f) => f.name)).toEqual(['a.png', 'img1.jpg', 'img2.jpg', 'img10.jpg']);
  });
  it('mixes dropped files and folders', async () => {
    expect((await dropFiles(drop([file('one.png'), dir('d', [file('two.png')])]))).map((f) => f.name)).toEqual(['one.png', 'two.png']);
  });
  it('plain files use the drop\'s file list as is', async () => {
    const f = new File(['y'], 'plain.png');
    expect(await dropFiles(drop([file('plain.png')], [f]))).toEqual([f]);
  });
});
