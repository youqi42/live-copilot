// The brain. Owns adapter state, persists it, and pushes it to any open side panel.
// Step 1: read-only. No write actions exist yet.

import { TikTokAdapter } from '../adapters/tiktok';
import type { PageToWorker, PanelState, PanelToWorker, WorkerToPanel } from '../shared/protocol';

const adapter = new TikTokAdapter();
const panels = new Set<chrome.runtime.Port>();
let pageTabId: number | null = null;
let pagePort: chrome.runtime.Port | null = null;
const PANEL_MESSAGES = 300;
const PERSIST_KEY = 'session-v1';

chrome.sidePanel?.setPanelBehavior?.({ openPanelOnActionClick: true }).catch(() => {});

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
    activity: adapter.getActivity().slice(-100),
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
        },
      })
      .catch(() => {});
  }, 2000);
}

// Restore after the worker was suspended and woke up again.
const restored = chrome.storage.session.get(PERSIST_KEY).then((r) => {
  const s = r[PERSIST_KEY];
  if (s) adapter.restore(s as Parameters<typeof adapter.restore>[0]);
});

adapter.onEvent((e) => {
  if (e.type === 'room' && e.roomId) {
    // A different LIVE room means a new session. Keep it simple in step 1: start fresh.
    // (Step 3 moves sessions to IndexedDB keyed by room_id.)
  }
  schedulePush();
  if (e.type !== 'health') schedulePersist();
});

chrome.runtime.onConnect.addListener((port) => {
  if (port.name === 'page') {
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
          { exportedAt: new Date().toISOString(), platform: adapter.id, roomId: adapter.context?.roomId ?? null, messages: adapter.getMessages(), activity: adapter.getActivity(), stats: adapter.getStats(), products: adapter.getProducts() },
          null,
          2,
        );
        port.postMessage({ kind: 'export', json } satisfies WorkerToPanel);
      } else if (msg.kind === 'wipe-session') {
        adapter.reset();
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
