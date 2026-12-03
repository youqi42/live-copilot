import { useMemo, useState } from 'react';
import type { HealthCheck, Product } from '../adapters/types';
import type { DashboardView, PanelState } from '../shared/protocol';
import { statChange } from '../core/insights/basic';
import { CommentLog } from '../ui/CommentLog';
import { useWorker } from '../ui/useWorker';
import { useNow } from '../ui/useNow';
import { SAY_NEXT_TTL_MS, cartLabel, liveCallouts, useDerived } from '../ui/sell';
import { MoodBar } from '../ui/MoodBar';
import { AiSettingsPanel } from '../ui/AiSettings';
import { Requests } from '../ui/Requests';
import { compact, mmss, money, pct } from '../ui/format';

/** Compact sell-first panel. LIVE Manager already shows raw chat and products, so this shows only what to act on. */
export function App() {
  const { state, send, exportSession } = useWorker();
  const now = useNow(1000);
  const [popout, setPopout] = useState(false);
  const [diag, setDiag] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  if (!state) return <div className="empty">Connecting…</div>;
  const live = state.connected && state.lastTickAt != null && now - state.lastTickAt < 5000;
  const open = (view: DashboardView) => {
    send({ kind: 'open-dashboard', view });
    setPopout(false);
  };

  return (
    <div className="app">
      <header>
        <div className="brand">
          LIVE Copilot <span className={'dot ' + (live ? 'on' : 'off')} title={live ? 'Reading LIVE Manager' : 'Open LIVE Manager during a LIVE'} />
        </div>
        <button className="popout" onClick={() => setPopout((v) => !v)} aria-expanded={popout} title="Open the full dashboard in its own window">
          ⧉ Open dashboard
        </button>
      </header>
      {popout && (
        <div className="popout-menu" role="dialog" aria-label="Which view?">
          <div className="q">Open the full dashboard as</div>
          <button onClick={() => open('host')}>
            <b>Host</b>
            <span>Big type for the person on camera: what viewers ask for, the suggestion and the pinned product.</span>
          </button>
          <button onClick={() => open('producer')}>
            <b>Operator</b>
            <span>Everything for the person running the LIVE: KPIs, requests, mood and suggestions with Done, buyers to call out, comments.</span>
          </button>
        </div>
      )}
      {!live && <div className="banner">Not reading a LIVE. Open LIVE Manager during a LIVE (reload the tab once after installing or updating).</div>}
      <Sell s={state} now={now} onDone={(id) => send({ kind: 'mark-done', id, record: { at: Date.now(), by: 'producer' } })} />
      <footer>
        <button className="link" onClick={() => setAiOpen((v) => !v)}>
          {aiOpen ? 'Hide AI' : 'AI'}
        </button>{' '}
        <button className="link" onClick={() => setDiag((v) => !v)}>
          {diag ? 'Hide diagnostics' : 'Diagnostics'}
        </button>
      </footer>
      {aiOpen && <AiSettingsPanel ai={state.ai} send={send} />}
      {diag && (
        <Health
          state={state}
          onExport={async () => {
            const json = await exportSession();
            const a = document.createElement('a');
            a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
            a.download = `live-session-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`;
            a.click();
          }}
          onWipe={() => {
            if (confirm('Delete all chat and stats stored for this session?')) send({ kind: 'wipe-session' });
          }}
        />
      )}
    </div>
  );
}

function Sell({ s, now, onDone }: { s: PanelState; now: number; onDone: (id: string) => void }) {
  const { pin, alerts, sayNext, mood, requests, label } = useDerived(s, now);
  const st = s.stats;
  const vChange = statChange(s.statsHistory, 'viewers', 3 * 60_000, now);
  const tick = Math.floor(now / 5000);
  const callouts = liveCallouts(s, now, 3);

  return (
    <main>
      <div className="kpis">
        <Kpi l="GMV" v={money(st?.gmv)} />
        <Kpi l="Sold" v={compact(st?.itemsSold)} />
        <Kpi l="Viewers" v={compact(st?.viewers)} d={vChange} />
        <Kpi l="TTR" v={pct(st?.tapThroughRate)} />
      </div>

      <Pinned pin={pin} />

      {alerts.length > 0 && (
        <ul className="alerts">
          {alerts.slice(0, 2).map((a) => (
            <li key={a.id} className={a.level}>
              {a.text}
            </li>
          ))}
        </ul>
      )}

      <section className="requests-card">
        <h2>Requests from chat</h2>
        <Requests items={requests} now={now} onDone={onDone} max={3} />
      </section>

      <section className="say-next">
        <h2>Suggestions · from chat mood</h2>
        <MoodBar r={mood} compact ai={s.ai} now={now} />
        {sayNext.length === 0 && <div className="muted">Nothing to change. Keep selling the pinned product.</div>}
        {sayNext.map((it, i) => (
          <div key={it.id} className={'item ' + it.kind + ' mood-' + it.mood}>
            <i className="ttl" style={{ width: `${Math.max(0, Math.min(1, (it.expiresAt - now) / SAY_NEXT_TTL_MS)) * 100}%` }} />
            <span className="n">{i + 1}</span>
            <div className="body">
              <div className="t">{it.title}</div>
              <div className="m">{it.meta}</div>
            </div>
            <button className="done" onClick={() => onDone(it.id)} title="Mark done on every screen">
              Done
            </button>
          </div>
        ))}
      </section>

      <section>
        <h2>Call out buyers</h2>
        {callouts.length === 0 && <div className="muted">No buyer comments in the last 15s</div>}
        <ul className="list">
          {callouts.map((c) => (
            <li key={c.id} className="timed">
              <i className="ttl" style={{ width: `${Math.max(0, Math.min(1, (c.expiresAt - now) / SAY_NEXT_TTL_MS)) * 100}%` }} />
              <b>{c.nickname}</b>
              <span className="muted">
                {c.cartProductNos?.length ? ` · cart ${cartLabel(c.cartProductNos, label)}` : c.isCustomer ? ' · customer' : ''}
                {c.purchaseCount ? ` · bought ${c.purchaseCount}x` : ''}
              </span>
              <div className="sub">{c.text}</div>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2>Comments</h2>
        <CommentLog label={label} messages={s.messages} now={now} tags={s.ai?.tags} max={25} chips={3} />
      </section>
    </main>
  );
}

function Kpi({ l, v, d }: { l: string; v: string; d?: number | null }) {
  return (
    <div className="kpi">
      <div className="v">
        {v}
        {d != null && Math.abs(d) >= 0.01 && <span className={'delta ' + (d > 0 ? 'up' : 'down')}>{d > 0 ? '▲' : '▼'}{Math.round(Math.abs(d) * 100)}%</span>}
      </div>
      <div className="l">{l}</div>
    </div>
  );
}

function Pinned({ pin }: { pin?: Product }) {
  if (!pin) return <div className="pinned muted">No pinned product</div>;
  const fs = pin.flashSale;
  return (
    <div className="pinned">
      <div className="label">Pinned{pin.index != null ? ` · #${pin.index}` : ''}</div>
      <div className="title">{pin.title}</div>
      <div className="row">
        {pin.price && <b>{pin.price}</b>}
        {fs?.status === 'running' && fs.endsInSec != null && <span className={'timer ' + (fs.endsInSec < 60 ? 'urgent' : '')}>Flash ends {mmss(fs.endsInSec)}</span>}
        {fs?.status === 'ended' && <span className="timer urgent">Flash sale ended</span>}
        {fs?.quantityTotal ? <span className={pin.lowStock ? 'warn' : 'muted'}>{fs.quantityLeft}/{fs.quantityTotal} left</span> : null}
      </div>
    </div>
  );
}

function Health({ state, onExport, onWipe }: { state: PanelState; onExport: () => void; onWipe: () => void }) {
  return (
    <div className="health">
      <ul>
        {state.health.checks.map((c: HealthCheck) => (
          <li key={c.name} className={c.ok ? 'ok' : 'bad'}>
            <span className="mark">{c.ok ? '●' : '○'}</span> <b>{c.name}</b>
            <div className="detail">{c.detail}</div>
          </li>
        ))}
      </ul>
      <p className="muted small">
        Chat stored: {state.messageCount} · Products: {state.products.length} · Re-attached: {state.reattachCount}
      </p>
      <div className="actions">
        <button onClick={onExport}>Export session JSON</button>
        <button className="danger" onClick={onWipe}>
          Wipe session
        </button>
      </div>
      <p className="muted small">
        LIVE Copilot reads LIVE Manager's page data in your browser. Nothing leaves your computer unless you turn on Claude under AI. Later steps use undocumented TikTok endpoints, which can change without notice and may conflict with TikTok's terms.
      </p>
    </div>
  );
}
