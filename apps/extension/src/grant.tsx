import '@fontsource-variable/geist';
import '../../web/src/styles.css';
import './ext.css';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Check, Loader2, ShieldCheck } from 'lucide-react';
import { Logo } from './Logo';
import { ALL_SITES, applyTheme, t, type Msg, type SaveFormat } from './shared';

applyTheme();
document.title = t('grantTitle');
const q = new URLSearchParams(location.search);
const src = q.get('src') ?? '';
const format = (q.get('format') ?? 'png') as SaveFormat;

function Grant() {
  const [state, setState] = useState<'ask' | 'busy' | 'done' | 'denied' | 'failed'>('ask');
  const go = async () => {
    if (!(await chrome.permissions.request(ALL_SITES))) { setState('denied'); return; }
    setState('busy');
    const r = await chrome.runtime.sendMessage({ target: 'background', type: 'save', src, format } satisfies Msg);
    setState(r?.ok ? 'done' : 'failed');
    if (r?.ok) setTimeout(() => window.close(), 1500);
  };
  return (
    <main className="card">
      <Logo size={40} />
      <h1>{t('grantTitle')}</h1>
      <p>{t('grantWhy')}</p>
      {src && <img className="g-prev checker" src={src} alt="" referrerPolicy="no-referrer" />}
      <p className="priv"><ShieldCheck size={16} />{t('privacy')}</p>
      {state === 'done' ? <p className="ok"><Check size={16} />{t('saved')}</p>
        : <button type="button" className="btn primary wide" disabled={state === 'busy'} onClick={go}>
            {state === 'busy' ? <Loader2 className="spin" size={18} /> : null}{t('grantButton')}
          </button>}
      {state === 'denied' && <p className="muted">{t('grantDenied')}</p>}
      {state === 'failed' && <p className="err">{t('saveFailed')}</p>}
      <p className="muted small">{t('grantRevoke')}</p>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<Grant />);
