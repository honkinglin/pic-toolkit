import '@fontsource-variable/geist';
import '../../web/src/styles.css';
import './ext.css';
import { createRoot } from 'react-dom/client';
import ConvertTool from '../../web/src/components/ConvertTool';
import ToolIcon from '../../web/src/components/ToolIcon';
import { Logo } from './Logo';
import { applyTheme, dict, SITE_URL, t } from './shared';

applyTheme();
document.title = `${dict.tools.convert.name} · ${dict.site.name}`;

createRoot(document.getElementById('root')!).render(
  <>
    <header className="top">
      <div className="wrap">
        <span className="brand"><Logo />{dict.site.name}</span>
        <a className="btn sm" href={SITE_URL} target="_blank" rel="noopener">{t('moreTools')}</a>
      </div>
    </header>
    <div className="wrap">
      <div className="head">
        <span className="tile tint-blue"><ToolIcon id="convert" size={26} /></span>
        <div><h1>{dict.tools.convert.name}</h1><p>{t('converterDesc')}</p></div>
      </div>
      <ConvertTool mode="convert" ui={dict.ui} />
    </div>
  </>,
);
