import { useState } from 'react';
import type { ChatMessage, HealthCheck, LiveStats, Product } from '../adapters/types';
import type { PanelState } from '../shared/protocol';
import { useWorker } from '../ui/useWorker';

type Tab = 'chat' | 'products' | 'health' | 'host';

const BADGE_LABEL: Record<string, string> = { in_cart: 'In cart', regular: 'Regular', bought_this_live: 'Customer' };

export function App() {
  const { state, send, exportSession } = useWorker();
  const [tab, setTab] = useState<Tab>('chat');
  if (!state) return <div className="empty">Connecting…</div>;
  const broken = state.health.checks.filter((c) => !c.ok && c.name !== 'mute-context');

  return (
    <div className="app">
      <header>
        <div className="brand">
          LIVE Copilot <span className="ver">step 2 · read-only</span>
        </div>
        <span className={'dot ' + (state.connected && !isStale(state) ? 'on' : 'off')} title={state.url ?? ''} />
      </header>
      {broken.length > 0 && (
        <div className="banner" role="alert">
          {broken.slice(0, 2).map((c) => (
            <div key={c.name}>
              <b>{c.name}</b>: {c.detail}
            </div>
          ))}
        </div>
      )}
      <div className="open-dash">
        <button onClick={() => send({ kind: 'open-dashboard', view: 'producer' })}>Open producer screen</button>
        <button onClick={() => send({ kind: 'open-dashboard', view: 'host' })}>Open host screen</button>
      </div>
      <StatsBar stats={state.stats} />
      <nav>
        {(['chat', 'products', 'health', 'host'] as Tab[]).map((t) => (
          <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
            {t === 'chat' ? `Chat (${state.messageCount})` : t === 'products' ? `Products (${state.products.length})` : t === 'health' ? 'Health' : 'Host'}
          </button>
        ))}
      </nav>
      <main>
        {tab === 'chat' && <ChatFeed messages={state.messages} />}
        {tab === 'products' && <Products products={state.products} />}
        {tab === 'health' && (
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
        {tab === 'host' && <div className="empty">Host module (teleprompter) comes later. Pinned product context will show here.</div>}
      </main>
    </div>
  );
}

function isStale(s: PanelState) {
  return !s.lastTickAt || Date.now() - s.lastTickAt > 5000;
}

function fmtMoney(n?: number) {
  return n == null ? '–' : '$' + n.toLocaleString(undefined, { maximumFractionDigits: 0 });
}
function fmtNum(n?: number) {
  return n == null ? '–' : n.toLocaleString();
}

function StatsBar({ stats }: { stats: LiveStats | null }) {
  if (!stats) return <div className="stats muted">No stats yet</div>;
  return (
    <div className="stats">
      <Stat label="GMV" value={fmtMoney(stats.gmv)} />
      <Stat label="Sold" value={fmtNum(stats.itemsSold)} />
      <Stat label="Viewers" value={fmtNum(stats.viewers)} />
      <Stat label="Clicks" value={fmtNum(stats.productClicks)} />
      <Stat label="TTR" value={stats.tapThroughRate == null ? '–' : (stats.tapThroughRate * 100).toFixed(1) + '%'} />
      {stats.platformSuggestion && <div className="suggestion">TikTok: {stats.platformSuggestion}</div>}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="stat">
      <div className="v">{value}</div>
      <div className="l">{label}</div>
    </div>
  );
}

function ChatFeed({ messages }: { messages: ChatMessage[] }) {
  const [showPresets, setShowPresets] = useState(false);
  const shown = messages.filter((m) => showPresets || !m.isPreset).slice(-150).reverse();
  const presetCount = messages.filter((m) => m.isPreset).length;
  return (
    <div>
      <label className="toggle">
        <input type="checkbox" checked={showPresets} onChange={(e) => setShowPresets(e.target.checked)} /> Show preset comments ({presetCount} hidden)
      </label>
      {shown.length === 0 && <div className="empty">No chat yet. Open LIVE Manager during a LIVE.</div>}
      <ul className="feed">
        {shown.map((m) => (
          <li key={m.id} className={(m.isHost ? 'host ' : '') + (m.isPreset ? 'preset' : '')}>
            <span className="time">{new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
            <span className="nick">{m.nickname}</span>
            {m.isHost && <span className="tag host">Host</span>}
            {m.badges.map((b) => (
              <span key={b} className={'tag ' + b}>
                {b === 'in_cart' && m.cartProductNos?.length
                  ? `Cart: ${m.cartProductNos.map((n) => 'No.' + n).join(', ')}${m.cartMoreCount ? ` +${m.cartMoreCount}` : ''}`
                  : b === 'regular' && m.purchaseCount
                    ? `Bought ${m.purchaseCount}x`
                    : BADGE_LABEL[b]}
              </span>
            ))}
            <div className="text">{m.text}</div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Products({ products }: { products: Product[] }) {
  if (!products.length) return <div className="empty">No products found yet.</div>;
  return (
    <ul className="products">
      {products.map((p) => (
        <li key={p.id} className={p.pinned ? 'pinned' : ''}>
          <div className="title">
            {p.index != null && <b>{p.index}. </b>}
            {p.title}
            {p.pinned && <span className="tag host">Pinned</span>}
          </div>
          <div className="meta">
            {p.price && <span>{p.price}</span>}
            {p.stock != null && <span className={p.lowStock ? 'warn' : ''}>{p.lowStock ? 'Low stock' : 'Stock'}: {p.stock}</span>}
            {p.flashSale && (
              <span>
                Flash sale {p.flashSale.round ? `R${p.flashSale.round} ` : ''}
                {p.flashSale.status}
                {p.flashSale.endsInSec != null ? ` (${Math.floor(p.flashSale.endsInSec / 60)}:${String(p.flashSale.endsInSec % 60).padStart(2, '0')})` : ''}
              </span>
            )}
            {p.clicks != null && <span>Clicks {p.clicks}</span>}
            {p.addedToCart != null && <span>Cart {p.addedToCart}</span>}
            {p.sold != null && <span>Sold {p.sold}</span>}
          </div>
        </li>
      ))}
    </ul>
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
      <p className="muted">
        History in page: {state.historySize} · Stored: {state.messageCount} · Re-attached: {state.reattachCount}
        {state.lastReattach ? ` (last ${state.lastReattach})` : ''}
      </p>
      <details>
        <summary>streamer_desktop endpoints seen ({state.context.endpoints.length})</summary>
        <ul className="endpoints">
          {state.context.endpoints.map((e) => (
            <li key={e.method + e.path}>
              <code>
                {e.method} {e.path}
              </code>{' '}
              ×{e.count}
              {e.bodyKeys.length ? <span className="muted"> body: {e.bodyKeys.join(', ')}</span> : null}
            </li>
          ))}
        </ul>
      </details>
      <div className="actions">
        <button onClick={onExport}>Export session JSON</button>
        <button className="danger" onClick={onWipe}>
          Wipe session
        </button>
      </div>
      <p className="muted small">
        LIVE Copilot reads LIVE Manager's page data in your browser. Nothing leaves your computer. Later steps use undocumented TikTok endpoints, which can change without notice and may conflict with TikTok's terms.
      </p>
    </div>
  );
}
