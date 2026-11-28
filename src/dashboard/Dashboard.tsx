import { useEffect, useMemo, useState } from 'react';
import type { PanelState, DashboardView, PanelToWorker } from '../shared/protocol';
import type { Product } from '../adapters/types';
import type { Cues, ItemId } from '../core/shared';
import { slotsFor, type SlotArea } from './slots';
import './modules';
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

/** One "Say next" item. Interim: questions + a cart nudge. The intent-tagger module adds objections and more. */
export interface SayNext {
  /** Stable item id (see core/shared ItemId). */
  id: ItemId;
  cues: Cues;
  kind: 'answer' | 'nudge';
  title: string;
  meta: string;
  quotes: string[];
}

function buildSayNext(s: PanelState, now: number, pin: Product | undefined): SayNext[] {
  const answered = answeredQuestions(s.done);
  const qs: QuestionGroup[] = recentQuestions(s.messages, now, 6 * 60_000, answered);
  const items: SayNext[] = qs.slice(0, 3).map((g) => ({
    id: g.id,
    cues: { ...g.cues, productIds: productIdsFor(g.products, s.products) },
    kind: 'answer',
    title: g.sample.length > 70 ? g.sample.slice(0, 68) + '…' : g.sample,
    meta: `${g.users.length} ${g.users.length === 1 ? 'viewer' : 'viewers'}${g.buyers ? ` · ${g.buyers} ${g.buyers === 1 ? 'buyer' : 'buyers'}` : ''}${g.products.length ? ' · No.' + g.products.join(', No.') : ''}`,
    quotes: g.samples.slice(1, 3),
  }));
  const holders = cartHoldersFor(pin?.index, s.messages, now);
  const nudgeId = 'nudge:' + (pin?.id ?? '');
  const nudgeDoneAt = s.done[nudgeId]?.at ?? 0;
  if (pin && holders >= 2 && now - nudgeDoneAt > 3 * 60_000) {
    const nudge: SayNext = {
      id: nudgeId,
      cues: { productIds: [pin.id], keywords: ['carrito', 'cart', 'pagar', 'checkout'], userNames: [] },
      kind: 'nudge',
      title: `${holders} viewers have the pinned product in their cart`,
      meta: pin?.flashSale?.endsInSec != null ? `Flash sale ends in ${mmss(pin.flashSale.endsInSec)}, push checkout now` : 'Remind them to check out',
      quotes: [],
    };
    items.splice(Math.min(2, items.length), 0, nudge);
  }
  return items.slice(0, 3);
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
      if (e.key === 'p' || e.key === 'P') switchView('producer');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => {
    document.title = view === 'host' ? 'LIVE Copilot · Host' : 'LIVE Copilot · Producer';
  }, [view]);

  if (!state) return <div className="dash empty">Connecting to LIVE Copilot…</div>;
  return view === 'host' ? (
    <HostView s={state} now={now} onSwitch={() => switchView('producer')} />
  ) : (
    <ProducerView s={state} now={now} onSwitch={() => switchView('host')} onDone={(id) => send({ kind: 'mark-done', id, record: { at: Date.now(), by: 'producer' } })} send={send} />
  );
}

function useDerived(s: PanelState, now: number) {
  return useMemo(() => {
    const pin = pinnedProduct(s.products);
    // Live countdown between product refreshes.
    if (pin?.flashSale?.endsAt) pin.flashSale.endsInSec = Math.max(0, Math.round((pin.flashSale.endsAt - now) / 1000));
    const alerts = basicAlerts(s.stats, s.statsHistory, s.products, now);
    const sayNext = buildSayNext(s, now, pin);
    return { pin, alerts, sayNext };
  }, [s, Math.floor(now / 1000)]);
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
      <div className="label">Pinned{pin.index != null ? ` · No.${pin.index}` : ''}</div>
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
  const { pin, alerts, sayNext } = useDerived(s, now);
  const top = alerts.find((a) => a.level !== 'info');
  return (
    <div className="dash host">
      <header>
        <PinnedCard pin={pin} big />
        <div className="hdr-right">
          <Connection s={s} now={now} />
          <button className="switch" onClick={onSwitch} title="Switch to producer view (P)">
            Producer view
          </button>
        </div>
      </header>
      {top && <div className={'host-alert ' + top.level}>{top.text}</div>}
      <main className="say-next big">
        {sayNext.length === 0 && <div className="muted calm">No open questions right now. Keep selling the pinned product.</div>}
        {sayNext.map((it, i) => (
          <div key={it.id} className={'item ' + it.kind}>
            <div className="n">{i + 1}</div>
            <div>
              <div className="t">{it.kind === 'answer' ? `“${it.title}”` : it.title}</div>
              <div className="m">{it.meta}</div>
            </div>
          </div>
        ))}
      </main>
    </div>
  );
}

function ProducerView({ s, now, onSwitch, onDone, send }: { s: PanelState; now: number; onSwitch: () => void; onDone: (id: ItemId) => void; send: (m: PanelToWorker) => void }) {
  const { pin, alerts, sayNext } = useDerived(s, now);
  const st = s.stats;
  const vChange = statChange(s.statsHistory, 'viewers', 3 * 60_000, now);
  const demand = useMemo(() => demandByProduct(s.activity, now).slice(0, 6), [s.activity, Math.floor(now / 5000)]);
  const callouts = useMemo(() => buyerCallouts(s.messages, now), [s.messages, Math.floor(now / 5000)]);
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
        <div className="card grow">
          <h2>Demand, last 10 min</h2>
          {demand.length === 0 && <div className="muted">No product views or carts yet</div>}
          <table className="demand">
            <tbody>
              {demand.map((d) => (
                <tr key={d.productNo} className={pin?.index === d.productNo ? 'is-pinned' : ''}>
                  <td className="no">No.{d.productNo}</td>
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
        <Slots view="producer" area="left" s={s} now={now} send={send} />
      </section>
      <section className="col center">
        <div className="card say-next prod">
          <h2>Say next</h2>
          {sayNext.length === 0 && <div className="muted calm">No open buyer questions in the last 6 min.</div>}
          {sayNext.map((it, i) => (
            <div key={it.id} className={'item ' + it.kind}>
              <div className="n">{i + 1}</div>
              <div className="body">
                <div className="t">{it.kind === 'answer' ? `“${it.title}”` : it.title}</div>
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
          <div className="muted small foot">Interim: grouped questions from chat. Objections and scripted lines arrive with the intent tagger and Host modules.</div>
        </div>
        <Slots view="producer" area="center" s={s} now={now} send={send} />
      </section>
      <section className="col right">
        <div className="card grow">
          <h2>Call out buyers</h2>
          {callouts.length === 0 && <div className="muted">No buyer comments in the last 6 min</div>}
          <ul className="callouts">
            {callouts.map((c) => (
              <li key={c.userId}>
                <div className="who">
                  {c.nickname}
                  <span className="muted small">
                    {c.cartProductNos?.length ? ` · cart No.${c.cartProductNos.slice(0, 3).join(', ')}` : c.isCustomer ? ' · customer' : ''}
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
                <b>{b.nickname}</b> got No.{b.productNo}
                {b.amount ? ` for ${money(b.amount, 2)}` : ''} <span className="muted small">{ago(b.createdAt, now)}</span>
              </li>
            ))}
          </ul>
        </div>
        <Slots view="producer" area="right" s={s} now={now} send={send} />
        <div className="card">
          <h2>Moderation</h2>
          <div className="muted">Read-only for now. Muting arrives with the Moderation module.</div>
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
