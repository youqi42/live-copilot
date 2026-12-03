// The brain. Owns adapter state, persists it, and pushes it to any open side panel.
// Step 1: read-only. No write actions exist yet.

import { TikTokAdapter } from '../adapters/tiktok';
import type { Product } from '../adapters/types';
import type { ProductSample } from '../core/shared';
import { AiEngine } from './ai';
import { buildSummary, SUMMARY_INTERVAL_MS, withWriter, type SummaryReport } from '../core/reports/summary';
import { getSummaryWriter } from '../core/reports/writer';
import type { DashboardView, PageToWorker, PanelState, PanelToWorker, WorkerToPanel } from '../shared/protocol';

const adapter = new TikTokAdapter();
const panels = new Set<chrome.runtime.Port>();
let pageTabId: number | null = null;
let pagePort: chrome.runtime.Port | null = null;
const PANEL_MESSAGES = 300;
const PERSIST_KEY = 'session-v1';
const BOUNDS_KEY = 'dashboard-bounds-v1';
const statsHistory: PanelState['statsHistory'] = [];
let done: PanelState['done'] = {};
/** 5-minute summaries for the operator. */
let reports: SummaryReport[] = [];
let summaryFrom: number | null = null;
let summarizing = false;

async function summarize(to: number) {
  if (summarizing) return;
  summarizing = true;
  try {
    const from = Math.max(summaryFrom ?? to - SUMMARY_INTERVAL_MS, to - SUMMARY_INTERVAL_MS * 3);
    const base = buildSummary({ messages: adapter.getMessages(), activity: adapter.getActivity(), products: adapter.getProducts(), stats: adapter.getStats(), statsHistory }, from, to);
    const report = await withWriter(base, getSummaryWriter());
    reports = [...reports, report].slice(-48);
    summaryFrom = to;
    schedulePush();
    schedulePersist();
  } finally {
    summarizing = false;
  }
}

function maybeSummarize(at: number) {
  if (summaryFrom == null) summaryFrom = at;
  else if (at - summaryFrom >= SUMMARY_INTERVAL_MS) void summarize(at);
}
/** Per-product samples for the whole session (a sample when a number changes, at most every 15s per product). */
const productHistory: ProductSample[] = [];
const lastProductSample = new Map<string, ProductSample>();
const PRODUCT_HISTORY_MAX = 20_000;

function sampleProducts(products: Product[], at: number) {
  for (const p of products) {
    const s: ProductSample = { at, productId: p.id, productNo: p.index, clicks: p.clicks, addedToCart: p.addedToCart, sold: p.sold, stock: p.stock };
    const prev = lastProductSample.get(p.id);
    const same = prev && prev.clicks === s.clicks && prev.addedToCart === s.addedToCart && prev.sold === s.sold && prev.stock === s.stock;
    if (same || (prev && at - prev.at < 15_000)) continue;
    lastProductSample.set(p.id, s);
    productHistory.push(s);
  }
  if (productHistory.length > PRODUCT_HISTORY_MAX) productHistory.splice(0, productHistory.length - PRODUCT_HISTORY_MAX);
}
/** Open dashboard windows: windowId -> view. */
const dashboards = new Map<number, DashboardView>();

async function openDashboard(view: DashboardView) {
  for (const [id, v] of dashboards) {
    if (v === view) {
      // Already open: bring it to the front instead of opening a second one.
      await chrome.windows.update(id, { focused: true }).catch(() => dashboards.delete(id));
      if (dashboards.has(id)) return;
    }
  }
  type Bounds = Record<string, { left?: number; top?: number; width?: number; height?: number }>;
  const saved = ((await chrome.storage.local.get(BOUNDS_KEY))[BOUNDS_KEY] as Bounds | undefined)?.[view];
  const win = await chrome.windows.create({
    url: chrome.runtime.getURL(`dashboard.html?view=${view}`),
    type: 'popup',
    width: saved?.width ?? 1920,
    height: saved?.height ?? 1080,
    left: saved?.left,
    top: saved?.top,
    focused: true,
  });
  if (win?.id != null) dashboards.set(win.id, view);
}

chrome.windows.onBoundsChanged?.addListener(async (win) => {
  const view = win.id != null ? dashboards.get(win.id) : undefined;
  if (!view) return;
  const all = ((await chrome.storage.local.get(BOUNDS_KEY))[BOUNDS_KEY] ?? {}) as Record<string, unknown>;
  all[view] = { left: win.left, top: win.top, width: win.width, height: win.height };
  await chrome.storage.local.set({ [BOUNDS_KEY]: all });
});
chrome.windows.onRemoved.addListener((id) => dashboards.delete(id));

chrome.sidePanel?.setPanelBehavior?.({ openPanelOnActionClick: true }).catch(() => {});

const ai = new AiEngine({
  messages: () => adapter.getMessages(),
  products: () => adapter.getProducts(),
  stats: () => adapter.getStats(),
  changed: () => schedulePush(),
});

function panelState(): PanelState {
  const msgs = adapter.getMessages();
  const ctx = adapter.context;
  return {
    connected: !!pagePort,
    tabId: pageTabId,
    url: adapter.url,
    lastTickAt: adapter.lastTickAt,
    roomId: ctx?.roomId ?? null,
    historySize: adapter.historySize,
    messageCount: msgs.length,
    messages: msgs.slice(-PANEL_MESSAGES),
    activity: adapter.getActivity().slice(-400),
    stats: adapter.getStats(),
    products: adapter.getProducts(),
    health: adapter.health(),
    context: {
      haveRoomId: !!ctx?.roomId,
      haveAppId: ctx?.appId != null,
      haveStreamerKey: !!ctx?.ecStreamerKey,
      endpoints: ctx?.endpoints ?? [],
    },
    reattachCount: adapter.reattachCount,
    lastReattach: adapter.lastReattach,
    statsHistory,
    done,
    ai: ai.stateFor(msgs.slice(-PANEL_MESSAGES)),
    reports: reports.slice(-24),
  };
}

let pushTimer: ReturnType<typeof setTimeout> | null = null;
function schedulePush() {
  if (pushTimer) return;
  pushTimer = setTimeout(() => {
    pushTimer = null;
    const msg: WorkerToPanel = { kind: 'state', state: panelState() };
    for (const p of panels) {
      try {
        p.postMessage(msg);
      } catch {
        panels.delete(p);
      }
    }
  }, 250);
}

let persistTimer: ReturnType<typeof setTimeout> | null = null;
function schedulePersist() {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    chrome.storage.session
      .set({
        [PERSIST_KEY]: {
          messages: adapter.getMessages().slice(-1000),
          activity: adapter.getActivity().slice(-200),
          stats: adapter.getStats(),
          products: adapter.getProducts(),
          context: adapter.context,
          statsHistory: statsHistory.slice(-400),
          done,
          productHistory,
          reports,
          summaryFrom,
        },
      })
      .catch(() => {});
  }, 2000);
}

// Restore after the worker was suspended and woke up again.
const restored = chrome.storage.session.get(PERSIST_KEY).then((r) => {
  const s = r[PERSIST_KEY] as { statsHistory?: PanelState['statsHistory']; done?: PanelState['done']; productHistory?: ProductSample[]; reports?: SummaryReport[]; summaryFrom?: number | null } | undefined;
  if (s) {
    adapter.restore(s as Parameters<typeof adapter.restore>[0]);
    if (Array.isArray(s.statsHistory)) statsHistory.push(...s.statsHistory);
    if (s.done) done = s.done;
    if (Array.isArray(s.reports)) reports = s.reports;
    if (s.summaryFrom != null) summaryFrom = s.summaryFrom;
    if (Array.isArray(s.productHistory)) {
      productHistory.push(...s.productHistory);
      for (const x of s.productHistory) lastProductSample.set(x.productId, x);
    }
  }
});

adapter.onEvent((e) => {
  if (e.type === 'stats') {
    maybeSummarize(e.stats.at);
    const last = statsHistory.at(-1);
    if (!last || e.stats.at - last.at >= 10_000) {
      statsHistory.push({ at: e.stats.at, gmv: e.stats.gmv, viewers: e.stats.viewers, itemsSold: e.stats.itemsSold });
      const cutoff = e.stats.at - 60 * 60_000;
      while (statsHistory.length && statsHistory[0]!.at < cutoff) statsHistory.shift();
    }
  }
  if (e.type === 'products') sampleProducts(e.products, Date.now());
  if (e.type === 'messages') ai.onMessages();
  if (e.type === 'room' && e.roomId) {
    // A different LIVE room means a new session. Keep it simple in step 1: start fresh.
    // (Step 3 moves sessions to IndexedDB keyed by room_id.)
  }
  schedulePush();
  if (e.type !== 'health') schedulePersist();
});

chrome.runtime.onConnect.addListener((port) => {
  if (port.name === 'offscreen') {
    ai.attachOffscreen(port);
  } else if (port.name === 'page') {
    pagePort = port;
    pageTabId = port.sender?.tab?.id ?? null;
    port.onMessage.addListener(async (msg: PageToWorker) => {
      await restored;
      adapter.ingest(msg);
    });
    port.onDisconnect.addListener(() => {
      if (pagePort === port) pagePort = null;
      schedulePush();
    });
    schedulePush();
  } else if (port.name === 'panel') {
    panels.add(port);
    port.onMessage.addListener((msg: PanelToWorker) => {
      if (msg.kind === 'get-state') port.postMessage({ kind: 'state', state: panelState() } satisfies WorkerToPanel);
      else if (msg.kind === 'export-session') {
        const json = JSON.stringify(
          { exportedAt: new Date().toISOString(), platform: adapter.id, roomId: adapter.context?.roomId ?? null, messages: adapter.getMessages(), activity: adapter.getActivity(), stats: adapter.getStats(), products: adapter.getProducts(), productHistory, reports },
          null,
          2,
        );
        port.postMessage({ kind: 'export', json } satisfies WorkerToPanel);
      } else if (msg.kind === 'open-dashboard') {
        void openDashboard(msg.view);
      } else if (msg.kind === 'get-product-history') {
        port.postMessage({ kind: 'product-history', history: productHistory } satisfies WorkerToPanel);
      } else if (msg.kind === 'make-summary') {
        void summarize(Date.now());
      } else if (msg.kind === 'mark-done') {
        done = { ...done, [msg.id]: msg.record };
        schedulePush();
        schedulePersist();
      } else if (msg.kind === 'ai-settings') {
        void ai.updateSettings(msg.patch);
      } else if (msg.kind === 'ai-check') {
        void ai.checkProvider();
      } else if (msg.kind === 'wipe-session') {
        adapter.reset();
        ai.reset();
        statsHistory.length = 0;
        done = {};
        reports = [];
        summaryFrom = null;
        productHistory.length = 0;
        lastProductSample.clear();
        chrome.storage.session.remove(PERSIST_KEY).catch(() => {});
        schedulePush();
      }
    });
    port.onDisconnect.addListener(() => panels.delete(port));
    port.postMessage({ kind: 'state', state: panelState() } satisfies WorkerToPanel);
  }
});

// Health goes stale if the page stops ticking; refresh the panel's view of it every 2s.
setInterval(() => {
  if (panels.size) schedulePush();
}, 2000);
