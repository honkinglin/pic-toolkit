/**
 * Every file in a drop, folders included (read recursively, so a whole folder of photos can be dropped).
 * The entries must be taken synchronously in the drop handler: the DataTransfer is emptied afterwards.
 */
export function dropFiles(dt: Pick<DataTransfer, 'items' | 'files'>): Promise<File[]> {
  const entries = Array.from(dt.items ?? []).map((i) => i.webkitGetAsEntry?.()).filter((e): e is FileSystemEntry => !!e);
  if (!entries.some((e) => e.isDirectory)) return Promise.resolve(Array.from(dt.files));
  const walk = async (e: FileSystemEntry): Promise<File[]> => {
    if (e.isFile) return [await new Promise<File>((ok, no) => (e as FileSystemFileEntry).file(ok, no))];
    const reader = (e as FileSystemDirectoryEntry).createReader();
    const all: FileSystemEntry[] = [];
    // readEntries returns at most 100 at a time: call until it returns none.
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((ok, no) => reader.readEntries(ok, no));
      if (!batch.length) break;
      all.push(...batch);
    }
    all.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    return (await Promise.all(all.filter((c) => !c.name.startsWith('.')).map(walk))).flat();
  };
  return Promise.all(entries.map(walk)).then((l) => l.flat());
}
