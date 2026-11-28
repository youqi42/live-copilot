import { useEffect, useMemo, useState } from 'react';
import type { PanelState, DashboardView, PanelToWorker } from '../shared/protocol';
import type { Product } from '../adapters/types';
import type { Cues, ItemId } from '../core/shared';
import { slotsFor, type SlotArea } from './slots';
import './modules';
import { SAY_NEXT_TTL_MS, cartLabel, liveCallouts, useDerived } from '../ui/sell';
import { MoodBar } from '../ui/MoodBar';
import { Requests } from '../ui/Requests';
import { CommentLog } from '../ui/CommentLog';
import { useWorker } from '../ui/useWorker';
import { useNow } from '../ui/useNow';
import { ago, compact, mmss, money, pct } from '../ui/format';
import {
  basicAlerts,
  buyerCallouts,
  cartHoldersFor,
  demandByProduct,
  pinnedProduct,
  recentPurchases,
  answeredQuestions,
  productIdsFor,
  recentQuestions,
  statChange,
  type Alert,
  type QuestionGroup,
} from '../core/insights/basic';

function initialView(): DashboardView {
  const v = new URLSearchParams(location.search).get('view');
  return v === 'host' ? 'host' : 'producer';
}

export function Dashboard() {
  const { state, send } = useWorker();
  const [view, setView] = useState<DashboardView>(initialView);
  const now = useNow(1000);

  const switchView = (v: DashboardView) => {
    setView(v);
    history.replaceState(null, '', `?view=${v}`);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'h' || e.key === 'H') switchView('host');
      if (e.key === 'o' || e.key === 'O' || e.key === 'p' || e.key === 'P') switchView('producer');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => {
    document.title = view === 'host' ? 'LIVE Copilot · Host' : 'LIVE Copilot · Operator';
  }, [view]);

  if (!state) return <div className="dash empty">Connecting to LIVE Copilot…</div>;
  return view === 'host' ? (
    <HostView s={state} now={now} onSwitch={() => switchView('producer')} />
  ) : (
    <ProducerView s={state} now={now} onSwitch={() => switchView('host')} onDone={(id) => send({ kind: 'mark-done', id, record: { at: Date.now(), by: 'producer' } })} send={send} />
  );
}

function Connection({ s, now }: { s: PanelState; now: number }) {
  const live = s.connected && s.lastTickAt != null && now - s.lastTickAt < 5000;
  const broken = s.health.checks.filter((c) => !c.ok && c.name !== 'mute-context');
  return (
    <span className={'conn ' + (live && !broken.length ? 'ok' : 'bad')} title={broken.map((c) => `${c.name}: ${c.detail}`).join('\n')}>
      {live ? (broken.length ? `${broken.length} reader issue${broken.length > 1 ? 's' : ''}` : 'Live') : 'Not connected: open LIVE Manager'}
    </span>
  );
}

function PinnedCard({ pin, big }: { pin?: Product; big?: boolean }) {
  if (!pin) return <div className={'card pinned ' + (big ? 'big' : '')}><div className="muted">No pinned product</div></div>;
  const fs = pin.flashSale;
  return (
    <div className={'card pinned ' + (big ? 'big' : '')}>
      <div className="label">Pinned{pin.index != null ? ` · #${pin.index}` : ''}</div>
      <div className="title">{pin.title}</div>
      <div className="row">
        {pin.price && <span className="price">{pin.price}</span>}
        {fs?.status === 'running' && fs.endsInSec != null && <span className={'timer ' + (fs.endsInSec < 60 ? 'urgent' : '')}>Flash ends {mmss(fs.endsInSec)}</span>}
        {fs?.status === 'ended' && <span className="timer urgent">Flash sale ended</span>}
        {pin.stock != null && <span className={pin.lowStock ? 'warn' : 'muted'}>{fs?.quantityTotal ? `${fs.quantityLeft}/${fs.quantityTotal} left` : `${compact(pin.stock)} in stock`}</span>}
      </div>
      {!big && (pin.clicks != null || pin.addedToCart != null || pin.sold != null) && (
        <div className="row muted small">
          {pin.clicks != null && <span>{compact(pin.clicks)} clicks</span>}
          {pin.addedToCart != null && <span>{compact(pin.addedToCart)} carts</span>}
          {pin.sold != null && <span>{compact(pin.sold)} sold</span>}
        </div>
      )}
    </div>
  );
}

function AlertList({ alerts, max = 4 }: { alerts: Alert[]; max?: number }) {
  if (!alerts.length) return <div className="muted">All clear</div>;
  return (
    <ul className="alerts">
      {alerts.slice(0, max).map((a) => (
        <li key={a.id} className={a.level}>
          {a.text}
        </li>
      ))}
    </ul>
  );
}

function HostView({ s, now, onSwitch }: { s: PanelState; now: number; onSwitch: () => void }) {
  const { pin, alerts, sayNext, mood, requests, label } = useDerived(s, now);
  const top = alerts.find((a) => a.level !== 'info');
  return (
    <div className="dash host">
      <header>
        <PinnedCard pin={pin} big />
        <div className="hdr-right">
          <Connection s={s} now={now} />
          <button className="switch" onClick={onSwitch} title="Switch to operator view (O)">
            Operator view
          </button>
        </div>
      </header>
      {top && <div className={'host-alert ' + top.level}>{top.text}</div>}
      {requests.length > 0 && (
        <section className="host-requests">
          <h2>Viewers are asking</h2>
          <Requests items={requests} now={now} big max={2} />
        </section>
      )}
      <MoodBar r={mood} compact ai={s.ai} now={now} />
      <main className="say-next big">
        {sayNext.length === 0 && <div className="muted calm">Chat is fine. Keep selling the pinned product.</div>}
        {sayNext.map((it, i) => (
          <div key={it.id} className={'item ' + it.kind + ' mood-' + it.mood}>
            <i className="ttl" style={{ width: `${Math.max(0, Math.min(1, (it.expiresAt - now) / SAY_NEXT_TTL_MS)) * 100}%` }} />
            <div className="n">{i + 1}</div>
            <div>
              <div className="t">{it.title}</div>
              <div className="m">{it.meta}</div>
            </div>
          </div>
        ))}
      </main>
    </div>
  );
}

function ProducerView({ s, now, onSwitch, onDone, send }: { s: PanelState; now: number; onSwitch: () => void; onDone: (id: ItemId) => void; send: (m: PanelToWorker) => void }) {
  const { pin, alerts, sayNext, mood, requests, label } = useDerived(s, now);
  const st = s.stats;
  const vChange = statChange(s.statsHistory, 'viewers', 3 * 60_000, now);
  const demand = useMemo(() => demandByProduct(s.activity, now).slice(0, 4), [s.activity, Math.floor(now / 5000)]);
  const callouts = liveCallouts(s, now, 3);
  const buys = recentPurchases(s.activity, 5);
  const titleOf = (no: number, fallback?: string) => s.products.find((p) => p.index === no)?.title ?? fallback ?? '';

  return (
    <div className="dash producer">
      <header className="kpis">
        <Kpi label="GMV" value={money(st?.gmv)} />
        <Kpi label="Items sold" value={compact(st?.itemsSold)} />
        <Kpi label="Viewers" value={compact(st?.viewers)} delta={vChange} />
        <Kpi label="Product clicks" value={compact(st?.productClicks)} />
        <Kpi label="Tap-through" value={pct(st?.tapThroughRate)} />
        <div className="hdr-right">
          <Connection s={s} now={now} />
          <button className="switch" onClick={onSwitch} title="Switch to host view (H)">
            Host view
          </button>
        </div>
      </header>
      <section className="col left">
        <PinnedCard pin={pin} />
        <div className="card">
          <h2>Alerts</h2>
          <AlertList alerts={alerts} />
        </div>
        <div className="card">
          <h2>Demand, last 10 min</h2>
          {demand.length === 0 && <div className="muted">No product views or carts yet</div>}
          <table className="demand">
            <tbody>
              {demand.map((d) => (
                <tr key={d.productNo} className={pin?.index === d.productNo ? 'is-pinned' : ''}>
                  <td className="no">#{d.productNo}</td>
                  <td className="name">{titleOf(d.productNo, d.title)}</td>
                  <td className="num" title="views">{d.views}</td>
                  <td className="num" title="added to cart">{d.carts}</td>
                  <td className="num" title="purchases">{d.purchases}</td>
                  <td className={'trend ' + d.trend}>{d.trend === 'up' ? '↑' : d.trend === 'down' ? '↓' : '→'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {demand.length > 0 && <div className="muted small">views · carts · buys</div>}
        </div>
        <div className="card grow comments">
          <h2>Comments</h2>
          <CommentLog label={label} messages={s.messages} now={now} tags={s.ai?.tags} chips={5} />
        </div>
        <Slots view="producer" area="left" s={s} now={now} send={send} />
      </section>
      <section className="col center">
        <div className="card requests-card">
          <h2>Requests from chat</h2>
          <Requests items={requests} now={now} onDone={onDone} max={4} />
        </div>
        <div className="card say-next prod grow">
          <h2>Suggestions · from chat mood</h2>
          <MoodBar r={mood} ai={s.ai} now={now} />
          {sayNext.length === 0 && <div className="muted calm">Nothing to change. Keep selling the pinned product.</div>}
          {sayNext.map((it, i) => (
            <div key={it.id} className={'item ' + it.kind + ' mood-' + it.mood}>
              <i className="ttl" style={{ width: `${Math.max(0, Math.min(1, (it.expiresAt - now) / SAY_NEXT_TTL_MS)) * 100}%` }} />
              <div className="n">{i + 1}</div>
              <div className="body">
                <div className="t">{it.title}</div>
                <div className="m">{it.meta}</div>
                {it.quotes.map((q) => (
                  <div key={q} className="q">
                    “{q}”
                  </div>
                ))}
              </div>
              <button className="done" onClick={() => onDone(it.id)}>
                Done
              </button>
            </div>
          ))}
          <div className="muted small foot">Rule-based mood for now (Spanish and English). The LLM build will read chat more precisely.</div>
        </div>
        <Slots view="producer" area="center" s={s} now={now} send={send} />
      </section>
      <section className="col right">
        <Slots view="producer" area="right" s={s} now={now} send={send} />
        <div className="card callouts-card">
          <h2>Call out buyers</h2>
          {callouts.length === 0 && <div className="muted">No buyer comments in the last 15s</div>}
          <ul className="callouts">
            {callouts.map((c) => (
              <li key={c.userId} className="timed">
                <i className="ttl" style={{ width: `${Math.max(0, Math.min(1, (c.expiresAt - now) / SAY_NEXT_TTL_MS)) * 100}%` }} />
                <div className="who">
                  {c.nickname}
                  <span className="muted small">
                    {c.cartProductNos?.length ? ` · cart ${cartLabel(c.cartProductNos, label)}` : c.isCustomer ? ' · customer' : ''}
                    {c.purchaseCount ? ` · bought ${c.purchaseCount}x` : ''}
                  </span>
                </div>
                <div className="what">{c.text}</div>
              </li>
            ))}
          </ul>
        </div>
        <div className="card">
          <h2>Read on air</h2>
          {buys.length === 0 && <div className="muted">No purchases yet</div>}
          <ul className="buys">
            {buys.map((b) => (
              <li key={b.id}>
                <b>{b.nickname}</b> got {b.productNo != null ? label(b.productNo, b.productTitle) : 'an item'}
                {b.amount ? ` for ${money(b.amount, 2)}` : ''} <span className="muted small">{ago(b.createdAt, now)}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}

function Slots({ view, area, s, now, send }: { view: DashboardView; area: SlotArea; s: PanelState; now: number; send: (m: PanelToWorker) => void }) {
  return (
    <>
      {slotsFor(view, area).map(({ id, component: C }) => (
        <C key={id} state={s} now={now} send={send} />
      ))}
    </>
  );
}

function Kpi({ label, value, delta }: { label: string; value: string; delta?: number | null }) {
  return (
    <div className="kpi">
      <div className="v">
        {value}
        {delta != null && Math.abs(delta) >= 0.01 && <span className={'delta ' + (delta > 0 ? 'up' : 'down')}>{delta > 0 ? '↑' : '↓'}{Math.round(Math.abs(delta) * 100)}%</span>}
      </div>
      <div className="l">{label}</div>
    </div>
  );
}
