// MAIN-world entry. Small and dependency-free: reads LIVE Manager state once a second and
// posts only what's new. Holds no state that matters: after a reload it simply starts again.

import { PAGE_SOURCE, PROTOCOL_VERSION, type PageHealth, type PageToWorker, type RawActivityItem, type RawChatMessage } from '../shared/protocol';
import { TIKTOK } from '../adapters/tiktok/selectors';
import {
  findDataArray,
  findLists,
  findStatsPanel,
  findSuggestionText,
  getFiber,
  isActivityItem,
  isChatItem,
  readProducts,
  toRawActivity,
  toRawChat,
} from '../adapters/tiktok/fiber';
import { installNetHook } from './net-hook';

declare global {
  interface Window {
    __liveCopilotPage?: { version: number; tick: () => void };
  }
}

const TICK_MS = 1000;
const PRODUCTS_EVERY = 3;
const MAX_SENT_IDS = 6000;

function post(msg: PageToWorker) {
  window.postMessage({ source: PAGE_SOURCE, v: PROTOCOL_VERSION, msg }, location.origin);
}

function boot() {
  if (window.__liveCopilotPage) return; // already running (double injection)

  const netInstalled = installNetHook((context) => post({ kind: 'context', context }));

  let chatEl: Element | null = null;
  let activityEl: Element | null = null;
  let statsEl: Element | null = null;
  let sentChat = new Set<string>();
  let sentActivity = new Set<string>();
  let tickNo = 0;

  const tick = () => {
    tickNo++;
    const onLive = location.pathname.startsWith(TIKTOK.livePathPrefix);
    const health: PageHealth = {
      chatReader: { ok: false, detail: '' },
      activityReader: { ok: false, detail: '' },
      statsReader: { ok: false, detail: '' },
      productsReader: { ok: false, detail: '' },
      netHook: { ok: netInstalled(), detail: netInstalled() ? 'watching streamer_desktop requests' : 'could not wrap fetch/XHR' },
    };
    if (!onLive) {
      const d = 'not on a LIVE Manager page';
      health.chatReader.detail = health.activityReader.detail = health.statsReader.detail = health.productsReader.detail = d;
      post({ kind: 'tick', at: Date.now(), url: location.href, newMessages: [], historySize: 0, newActivity: [], statsText: null, products: null, health });
      return;
    }

    // Re-attach: the list nodes get replaced on layout changes, SPA navigation and re-renders.
    let reattached: string | undefined;
    if (!chatEl?.isConnected || !activityEl?.isConnected) {
      const lists = findLists(document);
      if (lists.chat !== chatEl) {
        if (chatEl) reattached = 'chat list replaced (layout change or re-render)';
        chatEl = lists.chat;
        sentChat = new Set();
      }
      if (lists.activity !== activityEl) {
        activityEl = lists.activity;
        sentActivity = new Set();
      }
    }

    // Chat
    const newMessages: RawChatMessage[] = [];
    let historySize = 0;
    if (!chatEl) {
      health.chatReader.detail = 'chat reader broken: no comment list found (is the chat panel open?)';
    } else {
      const first = chatEl.firstElementChild;
      const anyFiber = getFiber(chatEl) ?? (first ? getFiber(first) : null);
      if (!anyFiber) health.chatReader.detail = 'chat reader broken: React fiber key not found on chat list';
    }
    if (chatEl && !health.chatReader.detail) {
      const hit = findDataArray(chatEl, isChatItem);
      if (!hit) {
        health.chatReader.detail = `chat reader broken: fiber path not found (no message array within ${TIKTOK.fiberMaxDepth} levels)`;
        // The list may have gone stale without being detached; force a re-find next tick.
        chatEl = null;
      } else {
        historySize = hit.items.length;
        for (const item of hit.items) {
          const raw = toRawChat(item);
          if (!raw || sentChat.has(raw.id)) continue;
          sentChat.add(raw.id);
          newMessages.push(raw);
        }
        if (sentChat.size > MAX_SENT_IDS) sentChat = new Set([...sentChat].slice(-MAX_SENT_IDS / 2));
        health.chatReader = { ok: true, detail: `${historySize} messages in history (fiber depth ${hit.depth})` };
      }
    }

    // Activity (purchases, follows, gifts)
    const newActivity: RawActivityItem[] = [];
    if (!activityEl) {
      health.activityReader.detail = 'activity list not found (no purchases yet, or panel hidden)';
    } else {
      const hit = findDataArray(activityEl, isActivityItem);
      if (!hit) health.activityReader.detail = 'activity reader broken: fiber path not found';
      else {
        hit.items.forEach((item, i) => {
          const raw = toRawActivity(item, i);
          if (!raw || sentActivity.has(raw.id)) return;
          sentActivity.add(raw.id);
          newActivity.push(raw);
        });
        health.activityReader = { ok: true, detail: `${hit.items.length} activity items` };
      }
    }

    // Stats
    if (!statsEl?.isConnected) statsEl = findStatsPanel(document);
    let statsText: string | null = null;
    if (statsEl) {
      statsText = (statsEl as HTMLElement).innerText ?? null;
      const sug = findSuggestionText(document);
      if (sug && statsText && !statsText.includes(sug)) statsText += '\n' + sug;
      health.statsReader = { ok: true, detail: 'analytics panel found' };
    } else {
      health.statsReader.detail = 'stats reader broken: analytics panel labels not found';
    }

    // Products, every few ticks (heavier DOM scan)
    let products = null;
    if (tickNo % PRODUCTS_EVERY === 1) {
      products = readProducts(document);
      health.productsReader = products.length
        ? { ok: true, detail: `${products.length} product cards` }
        : { ok: false, detail: 'products reader: no product cards with stock text found' };
    } else {
      health.productsReader = { ok: true, detail: 'unchanged' };
    }

    post({ kind: 'tick', at: Date.now(), url: location.href, newMessages, historySize, newActivity, statsText, products, health, reattached });
  };

  window.__liveCopilotPage = { version: PROTOCOL_VERSION, tick };
  post({ kind: 'hello', url: location.href, at: Date.now() });
  setInterval(() => {
    try {
      tick();
    } catch (e) {
      // Never throw into the page. Report and keep going.
      console.debug('[LIVE Copilot] tick error', e);
    }
  }, TICK_MS);
}

boot();
