import type { ProductRequest } from '../core/insights/requests';
import { REQUEST_COUNTDOWN_MS } from '../core/insights/requests';
import { mmss } from './format';

/** "Ask to show" product requests. Countdown appears only in the last 15 seconds. */
export function Requests({ items, now, onDone, big, max = 4 }: { items: ProductRequest[]; now: number; onDone?: (id: string) => void; big?: boolean; max?: number }) {
  if (!items.length) return <div className="muted">No product requests right now</div>;
  return (
    <ul className={'requests' + (big ? ' big' : '')}>
      {items.slice(0, max).map((r) => {
        const left = r.expiresAt - now;
        const ending = left <= REQUEST_COUNTDOWN_MS;
        return (
          <li key={r.id} className={ending ? 'ending' : ''}>
            <span className="no">No.{r.productNo}</span>
            <div className="body">
              <div className="t">{r.title ?? 'Product ' + r.productNo}</div>
              <div className="m">
                {r.asks} {r.asks === 1 ? 'ask' : 'asks'}
                {r.names.length ? ` · ${r.names.slice(0, 3).join(', ')}${r.names.length > 3 ? ` +${r.names.length - 3}` : ''}` : ''}
              </div>
            </div>
            {ending && <span className="countdown">{mmss(Math.max(0, Math.ceil(left / 1000)))}</span>}
            {onDone && (
              <button className="done" onClick={() => onDone(r.id)} title="Shown on air">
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
