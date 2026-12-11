/** "photo.jpg?w=200" → "photo"; data:/blob: URLs → "image". */
export function baseName(src: string): string {
  try {
    const u = new URL(src);
    if (u.protocol === 'data:' || u.protocol === 'blob:') return 'image';
    const last = decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() ?? '');
    const stem = last.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_').trim();
    return stem.slice(0, 120) || 'image';
  } catch {
    return 'image';
  }
}
