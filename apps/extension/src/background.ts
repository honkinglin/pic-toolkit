import { ALL_SITES, baseName, SAVE_FORMATS, t, type ConvertReply, type Msg, type SaveFormat } from './shared';

const OFFSCREEN = 'offscreen.html';

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'pt', title: t('menuParent'), contexts: ['image'] });
    for (const [f, label] of SAVE_FORMATS) chrome.contextMenus.create({ id: `pt:${f}`, parentId: 'pt', title: t('menuSaveAs', label), contexts: ['image'] });
    chrome.contextMenus.create({ id: 'pt:sep', parentId: 'pt', type: 'separator', contexts: ['image'] });
    chrome.contextMenus.create({ id: 'pt:open', parentId: 'pt', title: t('menuOpenConverter'), contexts: ['image'] });
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const id = String(info.menuItemId);
  if (id === 'pt:open') { void chrome.tabs.create({ url: chrome.runtime.getURL('convert.html') }); return; }
  if (!id.startsWith('pt:') || !info.srcUrl) return;
  void save(info.srcUrl, id.slice(3) as SaveFormat, tab?.id, info.frameId);
});

chrome.runtime.onMessage.addListener((msg: Msg, _sender, reply) => {
  if (msg.target !== 'background' || msg.type !== 'save') return;
  save(msg.src, msg.format).then(reply, (e) => reply({ ok: false, message: String(e) }));
  return true;
});

async function ensureOffscreen() {
  const url = chrome.runtime.getURL(OFFSCREEN);
  const existing = await chrome.runtime.getContexts({ contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT], documentUrls: [url] });
  if (existing.length) return;
  await chrome.offscreen.createDocument({ url: OFFSCREEN, reasons: [chrome.offscreen.Reason.BLOBS], justification: 'Decode and re-encode images with WebAssembly codecs.' }).catch((e) => {
    if (!String(e).includes('single offscreen')) throw e; // created concurrently
  });
}

async function convert(src: string, format: SaveFormat): Promise<ConvertReply> {
  await ensureOffscreen();
  return chrome.runtime.sendMessage({ target: 'offscreen', type: 'convert', src, format } satisfies Msg);
}

/** Read the image from inside the page: works for same-origin, blob: and cookie-protected images. */
async function fetchInPage(src: string, tabId: number, frameId = 0): Promise<string | null> {
  try {
    const [res] = await chrome.scripting.executeScript({
      target: { tabId, frameIds: [frameId] },
      args: [src],
      func: async (u: string) => {
        const b = await (await fetch(u, { credentials: 'include' })).blob();
        return await new Promise<string>((ok, bad) => { const r = new FileReader(); r.onload = () => ok(r.result as string); r.onerror = bad; r.readAsDataURL(b); });
      },
    });
    return typeof res?.result === 'string' ? res.result : null;
  } catch {
    return null;
  }
}

// End-to-end tests can't click native context menus: they call this instead (test builds only).
if (import.meta.env.VITE_E2E) (globalThis as { __ptSave?: typeof save }).__ptSave = save;

let badgeTimer: ReturnType<typeof setTimeout> | undefined;
function badge(text: string, color = '#3b5bff', clearAfter = 0) {
  clearTimeout(badgeTimer);
  void chrome.action.setBadgeBackgroundColor({ color });
  void chrome.action.setBadgeText({ text });
  if (clearAfter) badgeTimer = setTimeout(() => void chrome.action.setBadgeText({ text: '' }), clearAfter);
}

async function save(src: string, format: SaveFormat, tabId?: number, frameId?: number): Promise<{ ok: boolean; message?: string }> {
  badge('…');
  try {
    // 1. Fetch from the extension (data: URLs, CORS-enabled images, or any site once the user allowed it).
    let r = await convert(src, format);
    // 2. Fetch from inside the page (activeTab is granted by the menu click).
    if (!r.ok && r.reason === 'fetch' && tabId !== undefined) {
      const data = await fetchInPage(src, tabId, frameId);
      if (data) r = await convert(data, format);
    }
    // 3. Still blocked: ask for permission on a page that explains why.
    if (!r.ok && r.reason === 'fetch' && !(await chrome.permissions.contains(ALL_SITES))) {
      badge('', undefined);
      const q = new URLSearchParams({ src, format });
      await chrome.tabs.create({ url: chrome.runtime.getURL(`grant.html?${q}`) });
      return { ok: false, message: 'permission' };
    }
    if (!r.ok) throw new Error(r.message);
    await chrome.downloads.download({ url: r.url, filename: `${baseName(src)}.${r.ext}`, conflictAction: 'uniquify' });
    badge('✓', '#0f7b57', 2500);
    return { ok: true };
  } catch (e) {
    console.error('[PicToolkit]', e);
    badge('!', '#c0283d', 5000);
    void chrome.action.setTitle({ title: `${t('extName')}: ${t('saveFailed')}` });
    return { ok: false, message: String(e) };
  }
}
