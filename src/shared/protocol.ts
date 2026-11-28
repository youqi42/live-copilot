import type { DoneRecord, ItemId, ProductSample } from '../core/shared';
import type { SummaryReport } from '../core/reports/summary';
// Typed messages between page (MAIN world) -> bridge (ISOLATED) -> service worker -> side panel.
// The page half sends raw, serializable data. Normalizing happens in the worker.

import type { AiSettings, AiState } from '../core/ai/types';
import type { AdapterHealth, ChatMessage, LiveStats, Product, ActivityEvent } from '../adapters/types';

export const PAGE_SOURCE = 'live-copilot/page';
export const BRIDGE_SOURCE = 'live-copilot/bridge';
export const PROTOCOL_VERSION = 1;

/** Raw chat message as read from React state. Only the fields we keep. */
export interface RawChatMessage {
  id: string;
  userId: string;
  nickName: string;
  username?: string;
  comment: string;
  createTime: number;
  type?: string | number;
  /** Every string found inside `badges`, flattened (labels like 常客). */
  badgeStrings: string[];
  /** Structured badges when the platform gives {type, text, tooltipText}. */
  badges?: { type?: number; text: string; tooltip?: string }[];
  /** Host flag if the platform data exposes one directly. */
  hostHint?: boolean;
}

export interface RawActivityItem {
  id: string;
  /** Platform type string, e.g. order_filter, add_to_cart_filter. */
  type?: string;
  text: string;
  userId?: string;
  nickName?: string;
  createTime?: number;
  productIndex?: number;
  productTitle?: string;
  productPrice?: string;
  aggregatedCount?: number;
  /** "Ask to show" requests (requests_filter): how many times this product was asked for. */
  requestCount?: number;
  /** Which feed it came from. */
  feed: 'orders' | 'engagement' | 'unknown';
}

export interface RawProduct {
  key: string;
  /** Card text (DOM), used for live stats (clicks, cart, sold) and as a fallback. */
  text: string;
  hasUnpin: boolean;
  /** Structured data from React state when available. */
  data?: {
    productId: string;
    title: string;
    price?: string;
    originalPrice?: string;
    stock?: number;
    pinned?: boolean;
    flashSale?: { status?: number; beginTime?: number; endTime?: number; price?: string };
  };
}

export interface PageHealth {
  chatReader: { ok: boolean; detail: string };
  activityReader: { ok: boolean; detail: string };
  engagementReader: { ok: boolean; detail: string };
  statsReader: { ok: boolean; detail: string };
  productsReader: { ok: boolean; detail: string };
  netHook: { ok: boolean; detail: string };
}

/** Context captured passively from the page's own requests. Never sent anywhere but the worker. */
export interface CapturedContext {
  roomId?: string;
  appId?: number | string;
  ecStreamerKey?: string;
  /** Query params the page sends on streamer_desktop calls (aid, locale, ...). */
  commonQuery?: Record<string, string>;
  /** Paths of streamer_desktop endpoints seen, with method and body keys. For finding unmute/list APIs. */
  endpoints: { method: string; path: string; bodyKeys: string[]; count: number; lastAt: number }[];
}

export type PageToWorker =
  | { kind: 'hello'; url: string; at: number }
  | {
      kind: 'tick';
      at: number;
      url: string;
      /** Messages not sent before (by id). On re-attach, the whole array is resent. */
      newMessages: RawChatMessage[];
      historySize: number;
      newActivity: RawActivityItem[];
      statsText: string | null;
      products: RawProduct[] | null;
      health: PageHealth;
      reattached?: string;
    }
  | { kind: 'context'; context: CapturedContext };

export interface PageEnvelope {
  source: typeof PAGE_SOURCE;
  v: number;
  msg: PageToWorker;
}

export function isPageEnvelope(x: unknown): x is PageEnvelope {
  if (!x || typeof x !== 'object') return false;
  const e = x as Record<string, unknown>;
  if (e.source !== PAGE_SOURCE || e.v !== PROTOCOL_VERSION) return false;
  const m = e.msg as Record<string, unknown> | undefined;
  return !!m && typeof m === 'object' && (m.kind === 'hello' || m.kind === 'tick' || m.kind === 'context');
}

/** State the worker pushes to the side panel. */
export interface PanelState {
  connected: boolean;
  tabId: number | null;
  url: string | null;
  lastTickAt: number | null;
  roomId: string | null;
  historySize: number;
  messageCount: number;
  messages: ChatMessage[];
  activity: ActivityEvent[];
  stats: LiveStats | null;
  products: Product[];
  health: AdapterHealth;
  context: { haveRoomId: boolean; haveAppId: boolean; haveStreamerKey: boolean; endpoints: CapturedContext['endpoints'] };
  reattachCount: number;
  lastReattach: string | null;
  /** Stats samples for trends (about one per 10s, last 60 min). */
  statsHistory: { at: number; gmv?: number; viewers?: number; itemsSold?: number }[];
  /** Items marked done (Say next lines, question clusters, call-outs), by item id. Shared by every window. */
  done: Record<ItemId, DoneRecord>;
  /** On-device tags, LLM insight and their status. Absent on old workers. */
  ai?: AiState;
  /** 5-minute operator summaries, oldest first (kept for the session). */
  reports: SummaryReport[];
}

export type DashboardView = 'host' | 'producer';

export type PanelToWorker =
  | { kind: 'get-state' }
  | { kind: 'export-session' }
  | { kind: 'wipe-session' }
  | { kind: 'open-dashboard'; view: DashboardView }
  | { kind: 'mark-done'; id: ItemId; record: DoneRecord }
  | { kind: 'get-product-history' }
  | { kind: 'ai-settings'; patch: Partial<AiSettings> }
  | { kind: 'ai-check' }
  | { kind: 'make-summary' };

export type WorkerToPanel =
  | { kind: 'state'; state: PanelState }
  | { kind: 'export'; json: string }
  | { kind: 'product-history'; history: ProductSample[] };
