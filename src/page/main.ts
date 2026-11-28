// MAIN-world entry. Small and dependency-free: reads LIVE Manager state once a second and
// posts only what's new. Holds no state that matters: after a reload it simply starts again.

import { PAGE_SOURCE, PROTOCOL_VERSION, type PageHealth, type PageToWorker, type RawActivityItem, type RawChatMessage, type RawProduct } from '../shared/protocol';
import { TIKTOK } from '../adapters/tiktok/selectors';
import {
  findDataArray,
  findLists,
  findStatsPanel,
  findSuggestionText,
  getFiber,
  isChatItem,
  isFeedItem,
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

function trim(set: Set<string>): Set<string> {
  return set.size > MAX_SENT_IDS ? new Set([...set].slice(-MAX_SENT_IDS / 2)) : set;
}

function boot() {
  if (window.__liveCopilotPage) return; // already running (double injection)

  const netInstalled = installNetHook((context) => post({ kind: 'context', context }));

  let chatEl: Element | null = null;
  let ordersEl: Element | null = null;
  let engagementEl: Element | null = null;
  let statsEl: Element | null = null;
  let sentChat = new Set<string>();
  let sentFeed = new Set<string>();
  let tickNo = 0;

  /** Read one feed list into newActivity; returns a health entry. */
  const readFeed = (el: Element | null, feed: RawActivityItem['feed'], out: RawActivityItem[], label: string) => {
    if (!el) return { ok: false, detail: `${label} not found (panel hidden or no events yet)` };
    const hit = findDataArray(el, isFeedItem);
    if (!hit) return { ok: false, detail: `${label} reader broken: fiber path not found` };
    hit.items.forEach((item, i) => {
      const raw = toRawActivity(item, i, feed);
      if (!raw || sentFeed.has(raw.id)) return;
      sentFeed.add(raw.id);
      out.push(raw);
    });
    sentFeed = trim(sentFeed);
    return { ok: true, detail: `${hit.items.length} events` };
  };

  const tick = () => {
    tickNo++;
    const onLive = location.pathname.startsWith(TIKTOK.livePathPrefix);
    const health: PageHealth = {
      chatReader: { ok: false, detail: '' },
      activityReader: { ok: false, detail: '' },
      engagementReader: { ok: false, detail: '' },
      statsReader: { ok: false, detail: '' },
      productsReader: { ok: false, detail: '' },
      netHook: { ok: netInstalled(), detail: netInstalled() ? 'watching streamer_desktop requests' : 'could not wrap fetch/XHR' },
    };
    if (!onLive) {
      const d = 'not on a LIVE Manager page';
      for (const k of ['chatReader', 'activityReader', 'engagementReader', 'statsReader', 'productsReader'] as const) health[k].detail = d;
      post({ kind: 'tick', at: Date.now(), url: location.href, newMessages: [], historySize: 0, newActivity: [], statsText: null, products: null, health });
      return;
    }

    // Re-attach: list nodes get replaced on layout changes, SPA navigation and re-renders.
    let reattached: string | undefined;
    if (!chatEl?.isConnected || !ordersEl?.isConnected || !engagementEl?.isConnected) {
      const lists = findLists(document);
      if (lists.chat !== chatEl) {
        if (chatEl) reattached = 'chat list replaced (layout change or re-render)';
        chatEl = lists.chat;
        sentChat = new Set();
      }
      if (lists.orders !== ordersEl || lists.engagement !== engagementEl) {
        ordersEl = lists.orders;
        engagementEl = lists.engagement;
        sentFeed = new Set();
      }
    }

    // Chat
    const newMessages: RawChatMessage[] = [];
    let historySize = 0;
    if (!chatEl) {
      health.chatReader.detail = 'chat reader broken: no comment list found (is the chat panel open?)';
    } else {
      const first = chatEl.firstElementChild;
      if (!getFiber(chatEl) && !(first && getFiber(first))) health.chatReader.detail = 'chat reader broken: React fiber key not found on chat list';
    }
    if (chatEl && !health.chatReader.detail) {
      const hit = findDataArray(chatEl, isChatItem);
      if (!hit) {
        health.chatReader.detail = `chat reader broken: fiber path not found (no message array within ${TIKTOK.fiberMaxDepth} levels)`;
        chatEl = null; // force a re-find next tick
      } else {
        historySize = hit.items.length;
        for (const item of hit.items) {
          const raw = toRawChat(item);
          if (!raw || sentChat.has(raw.id)) continue;
          sentChat.add(raw.id);
          newMessages.push(raw);
        }
        sentChat = trim(sentChat);
        health.chatReader = { ok: true, detail: `${historySize} messages in history (fiber depth ${hit.depth})` };
      }
    }

    // Purchases and engagement (add to cart, product views, follows)
    const newActivity: RawActivityItem[] = [];
    health.activityReader = readFeed(ordersEl, 'orders', newActivity, 'purchases feed');
    health.engagementReader = readFeed(engagementEl, 'engagement', newActivity, 'cart and views feed');

    // Stats
    if (!statsEl?.isConnected) statsEl = findStatsPanel(document);
    let statsText: string | null = null;
    if (statsEl) {
      statsText = (statsEl as HTMLElement).innerText ?? null;
      const sug = findSuggestionText(document);
      if (sug && statsText) statsText = statsText.replace(/\nSuggestion[\s\S]*$/, '') + '\n' + sug;
      health.statsReader = { ok: true, detail: 'analytics panel found' };
    } else {
      health.statsReader.detail = 'stats reader broken: analytics panel labels not found';
    }

    // Products, every few ticks (heavier scan)
    let products: RawProduct[] | null = null;
    if (tickNo % PRODUCTS_EVERY === 1) {
      const r = readProducts(document);
      products = r.products;
      health.productsReader =
        r.source === 'fiber'
          ? { ok: true, detail: `${r.products.length} products from app state` }
          : r.source === 'dom'
            ? { ok: true, detail: `${r.products.length} visible product cards (app state not found, fallback)` }
            : { ok: false, detail: 'products reader: no product list found' };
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
