import { REQUEST_COUNTDOWN_MS, REQUEST_LABELS, type ViewerRequest } from '../core/insights/requests';
import { mmss } from './format';

/** Viewer requests from chat (plus Ask to show). Product ones first. Countdown appears only in the last 15 seconds. */
export function Requests({ items, now, onDone, big, max = 5 }: { items: ViewerRequest[]; now: number; onDone?: (id: string) => void; big?: boolean; max?: number }) {
  if (!items.length) return <div className="muted">No requests right now</div>;
  return (
    <ul className={'requests' + (big ? ' big' : '')}>
      {items.slice(0, max).map((r) => {
        const left = r.expiresAt - now;
        const ending = left <= REQUEST_COUNTDOWN_MS;
        const who = r.names.length ? `${r.names.slice(0, 3).join(', ')}${r.names.length > 3 ? ` +${r.names.length - 3}` : ''}` : '';
        const n = r.asks;
        return (
          <li key={r.id} className={(ending ? 'ending ' : '') + (r.productNo != null ? 'is-product' : 'is-other')}>
            <span className="no">{r.productNo != null ? `No.${r.productNo}` : REQUEST_LABELS[r.type]}</span>
            <div className="body">
              <div className="t">
                {r.productNo != null ? (r.title ?? 'Product ' + r.productNo) : `“${r.samples[0] ?? ''}”`}
              </div>
              <div className="m">
                {r.productNo != null && (
                  <span className="types">
                    {r.types.map((t) => (
                      <span key={t} className={'rtype ' + t}>
                        {t === 'product' ? 'question' : REQUEST_LABELS[t]}
                      </span>
                    ))}
                  </span>
                )}
                {n} {n === 1 ? 'viewer' : 'viewers'}
                {r.askToShow ? ` · ${r.askToShow} tapped Ask to show` : ''}
                {who ? ` · ${who}` : ''}
              </div>
              {!big && r.productNo != null && r.samples[0] && <div className="q">“{r.samples[0]}”</div>}
            </div>
            {ending && <span className="countdown">{mmss(Math.max(0, Math.ceil(left / 1000)))}</span>}
            {onDone && (
              <button className="done" onClick={() => onDone(r.id)} title="Handled on air">
                Done
              </button>
            )}
            {ending && <i className="ttl" style={{ width: `${Math.max(0, left / REQUEST_COUNTDOWN_MS) * 100}%` }} />}
          </li>
        );
      })}
    </ul>
  );
}
