import '@fontsource-variable/geist';
import '../../web/src/styles.css';
import './ext.css';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowUpRight, Check, MousePointerClick, ShieldCheck } from 'lucide-react';
import ToolIcon from '../../web/src/components/ToolIcon';
import { href, TOOL_IDS, TOOL_META } from '../../web/src/i18n';
import { Logo } from './Logo';
import { ALL_SITES, applyTheme, dict, locale, SITE_URL, t } from './shared';

applyTheme();
const WEB_TOOLS = TOOL_IDS.filter((id) => id !== 'convert');

function Popup() {
  const [allowed, setAllowed] = useState<boolean | null>(null);
  useEffect(() => { void chrome.permissions.contains(ALL_SITES).then(setAllowed); void chrome.action.setBadgeText({ text: '' }); }, []);
  const open = (url: string) => { void chrome.tabs.create({ url }); window.close(); };
  const allow = async () => setAllowed(await chrome.permissions.request(ALL_SITES));

  return (
    <main>
      <header className="p-head"><Logo size={24} /><b>{dict.site.name}</b></header>
      <button type="button" className="p-main" onClick={() => open(chrome.runtime.getURL('convert.html'))}>
        <span className="tile tint-blue"><ToolIcon id="convert" size={20} /></span>
        <span><b>{dict.tools.convert.name}</b><small>{t('popupConvertHint')}</small></span>
      </button>
      <p className="p-tip"><MousePointerClick size={15} />{t('popupRightClick')}</p>
      <h2>{t('moreTools')}</h2>
      <ul className="p-tools">
        {WEB_TOOLS.map((id) => (
          <li key={id}>
            <button type="button" onClick={() => open(SITE_URL + href(locale, id))} title={dict.tools[id].desc}>
              <span className={`tile tint-${TOOL_META[id].tint}`}><ToolIcon id={id} size={15} /></span>
              <span className="nm">{dict.tools[id].name}</span>
              <ArrowUpRight size={13} className="go" />
            </button>
          </li>
        ))}
      </ul>
      <footer className="p-foot">
        {allowed === false ? (
          <button type="button" className="btn sm wide" onClick={allow} title={t('grantWhy')}>{t('allowAllSites')}</button>
        ) : allowed ? (
          <span className="ok"><Check size={14} />{t('allSitesAllowed')}</span>
        ) : null}
        <span className="priv"><ShieldCheck size={14} />{t('privacy')}</span>
      </footer>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<Popup />);
