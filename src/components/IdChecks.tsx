import { Check, ClipboardCheck, RotateCcw, RotateCwSquare, TriangleAlert } from 'lucide-react';
import type { IdCheck, IdSpec } from '@core';
import type { Dict } from '../i18n';

const FRAMING = ['head', 'top', 'eyes', 'centre'];

/** The ID photo checklist: one line per check, with the measurement, the accepted range and what to do. */
export default function IdChecks({ ui, checks, spec, percent, onStraighten, onReframe }: {
  ui: Dict['ui']; checks: IdCheck[]; spec: IdSpec;
  /** Sizes in % of the height (photos for upload) instead of mm. */
  percent: boolean;
  /** Turn the picture until the eyes are level. */
  onStraighten: () => void;
  /** Back to the automatic framing; given when the user has moved or zoomed the photo. */
  onReframe?: () => void;
}) {
  const t = (key: string) => ui[key as keyof Dict['ui']];
  const n = (v: number) => (percent ? String(Math.round(v * 1000) / 10) : String(Math.round(v * spec.heightMm * 10) / 10));
  const unit = percent ? '%' : ' mm';
  const bad = checks.filter((c) => !c.ok);
  return (
    <section className="id-checks" aria-label={ui.idChecks}>
      <h2><ClipboardCheck size={17} />{ui.idChecks}
        <span className={bad.length ? 'warn' : 'ok'} role="status">{bad.length ? ui.idCheckSome.replace('{n}', String(bad.length)) : ui.idCheckAll}</span>
      </h2>
      <ul>
        {[...bad, ...checks.filter((c) => c.ok)].map((c) => (
          <li key={c.id} data-check={c.id} data-ok={c.ok}>
            {c.ok ? <Check className="ok" size={16} strokeWidth={2.5} aria-label={ui.idCheckOk} /> : <TriangleAlert className="warn" size={16} aria-label={ui.idCheckWarn} />}
            <span>
              {t(`idck_${c.id}`)}
              {c.value !== undefined && c.range && (
                <small>{n(c.value)}{unit} · {(c.official ? ui.idCheckRule : ui.idCheckTypical).replace('{range}', `${n(c.range[0])}–${n(c.range[1])}${unit}`)}</small>
              )}
              {!c.ok && <em>{t(`idfix_${c.id}${c.why ? `_${c.why}` : ''}`)}</em>}
              {!c.ok && c.id === 'tilt' && <button type="button" className="btn sm" onClick={onStraighten}><RotateCwSquare size={14} />{ui.idStraighten}</button>}
            </span>
          </li>
        ))}
      </ul>
      {onReframe && bad.some((c) => FRAMING.includes(c.id)) && <button type="button" className="btn sm" onClick={onReframe}><RotateCcw size={14} />{ui.idReframe}</button>}
      <p className="hint">{ui.idCheckNote}</p>
    </section>
  );
}
