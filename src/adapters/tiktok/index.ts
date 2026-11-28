// Worker half of the TikTok LIVE Manager adapter. Receives raw page data, normalizes it,
// and exposes the platform-neutral PlatformAdapter interface to the core.

import type {
  ActivityEvent,
  AdapterCapabilities,
  AdapterEvent,
  AdapterHealth,
  ActionResult,
  ChatMessage,
  KeywordResult,
  LiveStats,
  ModeratedAccount,
  PlatformAdapter,
  Product,
} from '../types';
import type { CapturedContext, PageHealth, PageToWorker, RawActivityItem } from '../../shared/protocol';
import { TIKTOK } from './selectors';
import { createPresetDetector, toChatMessage, type PresetDetector } from './parse-chat';
import { parseNumber, parseStats } from './parse-stats';
import { parseProduct } from './parse-products';
import { buildHealth } from './health';

const MAX_MESSAGES = 3000;
const MAX_ACTIVITY = 500;

export function activityKind(raw: RawActivityItem): ActivityEvent['kind'] {
  const t = (raw.type ?? '').toLowerCase();
  if (t.startsWith('order') || raw.feed === 'orders') return 'purchase';
  if (t.startsWith('add_to_cart')) return 'add_to_cart';
  if (t.startsWith('open_product')) return 'product_view';
  if (t.startsWith('follow')) return 'follow';
  if (t.startsWith('request')) return 'request';
  const x = raw.text.toLowerCase();
  if (/purchase/.test(x)) return 'purchase';
  if (/added .*to cart/.test(x)) return 'add_to_cart';
  if (/viewing/.test(x)) return 'product_view';
  if (/follow/.test(x)) return 'follow';
  return 'other';
}

export function toActivity(raw: RawActivityItem): ActivityEvent {
  const ct = raw.createTime;
  return {
    id: raw.id,
    kind: activityKind(raw),
    userId: raw.userId,
    nickname: raw.nickName,
    text: raw.text,
    createdAt: ct ? (ct < 1e12 ? ct * 1000 : ct) : Date.now(),
    productNo: raw.productIndex,
    productTitle: raw.productTitle,
    amount: raw.productPrice ? parseNumber(raw.productPrice) : undefined,
    count: raw.requestCount && raw.requestCount > 0 ? raw.requestCount : raw.aggregatedCount && raw.aggregatedCount > 0 ? raw.aggregatedCount + 1 : undefined,
  };
}

export class TikTokAdapter implements PlatformAdapter {
  readonly id = TIKTOK.platformId;
  /** Step 1 is read-only. Write capabilities turn on behind feature flags in step 4. */
  readonly capabilities: AdapterCapabilities = {
    mute: false,
    unmute: false,
    block: false,
    keywordFilter: false,
    mutedList: false,
    blockedList: false,
    products: true,
    stats: true,
  };

  private messages: ChatMessage[] = [];
  private messageIds = new Set<string>();
  private activity: ActivityEvent[] = [];
  private activityIds = new Set<string>();
  private stats: LiveStats | null = null;
  private products: Product[] = [];
  private pageHealth: PageHealth | null = null;
  lastTickAt: number | null = null;
  historySize = 0;
  url: string | null = null;
  context: CapturedContext | null = null;
  reattachCount = 0;
  lastReattach: string | null = null;
  private presets: PresetDetector = createPresetDetector();
  /** Product title -> "No." shown to viewers, learned from purchase and cart events. */
  private noByTitle = new Map<string, number>();
  private lastRawProducts: import('../../shared/protocol').RawProduct[] = [];
  private listeners = new Set<(e: AdapterEvent) => void>();

  /** Feed one message from the page half. */
  ingest(msg: PageToWorker): void {
    if (msg.kind === 'hello') {
      this.url = msg.url;
      this.emit({ type: 'reattached', reason: 'page loaded' });
      return;
    }
    if (msg.kind === 'context') {
      const prevRoom = this.context?.roomId ?? null;
      this.context = msg.context;
      if ((msg.context.roomId ?? null) !== prevRoom) this.emit({ type: 'room', roomId: msg.context.roomId ?? null });
      return;
    }
    // tick
    this.lastTickAt = msg.at;
    this.url = msg.url;
    this.pageHealth = msg.health;
    this.historySize = msg.historySize;
    if (msg.reattached) {
      this.reattachCount++;
      this.lastReattach = `${new Date(msg.at).toLocaleTimeString()}: ${msg.reattached}`;
      this.emit({ type: 'reattached', reason: msg.reattached });
    }

    const fresh: ChatMessage[] = [];
    for (const raw of msg.newMessages) {
      if (this.messageIds.has(raw.id)) continue; // page resends after re-attach; dedupe here
      this.messageIds.add(raw.id);
      fresh.push(toChatMessage(raw, this.presets));
    }
    if (fresh.length) {
      fresh.sort((a, b) => a.createdAt - b.createdAt);
      this.messages.push(...fresh);
      if (this.messages.length > MAX_MESSAGES) {
        const drop = this.messages.splice(0, this.messages.length - MAX_MESSAGES);
        for (const m of drop) this.messageIds.delete(m.id);
      }
      this.emit({ type: 'messages', messages: fresh });
    }

    const freshAct: ActivityEvent[] = [];
    for (const raw of msg.newActivity) {
      if (this.activityIds.has(raw.id)) continue;
      this.activityIds.add(raw.id);
      if (raw.productTitle && raw.productIndex != null) this.noByTitle.set(raw.productTitle, raw.productIndex);
      freshAct.push(toActivity(raw));
    }
    if (freshAct.length) {
      this.activity.push(...freshAct);
      if (this.activity.length > MAX_ACTIVITY) this.activity.splice(0, this.activity.length - MAX_ACTIVITY);
      this.emit({ type: 'activity', events: freshAct });
    }

    if (msg.statsText) {
      this.stats = parseStats(msg.statsText, null, msg.at);
      this.emit({ type: 'stats', stats: this.stats });
    }
    if (msg.products) this.lastRawProducts = msg.products;
    if (msg.products || freshAct.length) {
      // Re-parse so product numbers learned from new events and flash countdowns stay current.
      this.products = this.lastRawProducts.map((p) => parseProduct(p, this.noByTitle, msg.at));
      this.emit({ type: 'products', products: this.products });
    }
    this.emit({ type: 'health', health: this.health() });
  }

  /** Restore after a service-worker restart. */
  restore(s: { messages: ChatMessage[]; activity: ActivityEvent[]; stats: LiveStats | null; products: Product[]; context: CapturedContext | null }) {
    this.messages = s.messages;
    this.messageIds = new Set(s.messages.map((m) => m.id));
    this.activity = s.activity;
    this.activityIds = new Set(s.activity.map((a) => a.id));
    this.stats = s.stats;
    this.products = s.products;
    this.context = s.context;
  }

  reset() {
    this.messages = [];
    this.messageIds.clear();
    this.activity = [];
    this.activityIds.clear();
    this.stats = null;
    this.products = [];
    this.presets = createPresetDetector();
    this.noByTitle.clear();
    this.lastRawProducts = [];
  }

  getMessages(sinceId?: string): ChatMessage[] {
    if (!sinceId) return this.messages;
    const i = this.messages.findIndex((m) => m.id === sinceId);
    return i < 0 ? this.messages : this.messages.slice(i + 1);
  }
  getStats() {
    return this.stats;
  }
  getProducts() {
    return this.products;
  }
  getActivity() {
    return this.activity;
  }

  private disabled(): Promise<ActionResult> {
    return Promise.resolve({ ok: false, reason: 'disabled' });
  }
  mute() {
    return this.disabled();
  }
  unmute() {
    return this.disabled();
  }
  addKeyword(): Promise<KeywordResult> {
    return this.disabled();
  }
  getMutedList(): Promise<ModeratedAccount[]> {
    return Promise.resolve([]);
  }
  getBlockedList(): Promise<ModeratedAccount[]> {
    return Promise.resolve([]);
  }
  getKeywordList(): Promise<string[]> {
    return Promise.resolve([]);
  }

  health(now = Date.now()): AdapterHealth {
    return buildHealth(this.pageHealth, this.lastTickAt, this.context, now);
  }

  onEvent(cb: (e: AdapterEvent) => void) {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }
  private emit(e: AdapterEvent) {
    for (const l of this.listeners) l(e);
  }
}
