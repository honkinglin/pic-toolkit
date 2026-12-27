import { mayBeBlocked } from './inapp';

export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  mayBeBlocked();
  // Safari on iPhones first asks whether to download; the link must still work once the user has answered.
  setTimeout(() => URL.revokeObjectURL(url), 120_000);
}
