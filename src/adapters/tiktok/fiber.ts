// Page-side readers for TikTok LIVE Manager. Runs in the MAIN world.
// Pure DOM + React-fiber walking, no dependencies, no chrome.* APIs.

import { TIKTOK } from './selectors';
import type { RawActivityItem, RawChatMessage, RawProduct } from '../../shared/protocol';

type Fiber = { return: Fiber | null; memoizedProps?: Record<string, unknown> | null; child?: Fiber | null };

export function getFiber(el: Element): Fiber | null {
  for (const k of Object.keys(el)) {
    if (k.startsWith(TIKTOK.fiberKeyPrefix)) return (el as unknown as Record<string, Fiber>)[k] ?? null;
  }
  return null;
}

function textOf(el: Element): string {
  return (el as HTMLElement).innerText ?? el.textContent ?? '';
}

export interface ListPick {
  chat: Element | null;
  /** Purchases feed ("made a purchase"). */
  orders: Element | null;
  /** Add-to-cart, product views, follows feed. */
  engagement: Element | null;
  count: number;
}

/** First array under memoizedProps.data within a few fiber levels of the list element. */
export function listData(list: Element): unknown[] | null {
  let f = getFiber(list);
  for (let d = 0; f && d < 6; d++, f = f.return) {
    const data = f.memoizedProps?.data;
    if (Array.isArray(data)) return data;
  }
  return null;
}

type ListKind = 'chat' | 'orders' | 'engagement' | 'unknown';

/** Classify a virtual list by the shape of its React data, falling back to its text. Verified 2026-11-28. */
export function classifyList(el: Element): ListKind {
  const data = listData(el);
  const sample = data?.find((x) => x && typeof x === 'object') as { props?: Record<string, unknown> } | undefined;
  const props = sample?.props;
  if (props?.message && typeof props.message === 'object') return 'chat';
  const item = props?.item as Record<string, unknown> | undefined;
  if (item && typeof item === 'object') {
    const t = String(item.type ?? '');
    if (TIKTOK.feedTypes.orders.some((x) => t.startsWith(x))) return 'orders';
    return 'engagement';
  }
  const t = textOf(el).toLowerCase();
  if (TIKTOK.activityMarkers.some((m) => t.includes(m))) return 'orders';
  if (TIKTOK.engagementMarkers.some((m) => t.includes(m))) return 'engagement';
  return 'unknown';
}

/** Find the chat list, the purchases feed and the engagement feed, wherever the layout put them. */
export function findLists(doc: Document): ListPick {
  const lists = Array.from(doc.querySelectorAll(TIKTOK.virtualList)).filter(
    // Prefer the outermost match when both selectors hit nested nodes.
    (el, _i, all) => !all.some((o) => o !== el && o.contains(el)),
  );
  const pick: ListPick = { chat: null, orders: null, engagement: null, count: lists.length };
  let chatSize = -1;
  const unknown: Element[] = [];
  for (const el of lists) {
    const kind = classifyList(el);
    if (kind === 'orders') pick.orders ??= el;
    else if (kind === 'engagement') pick.engagement ??= el;
    else if (kind === 'chat') {
      const r = el.getBoundingClientRect();
      const size = r.width * r.height || el.childElementCount;
      if (size > chatSize) {
        pick.chat = el;
        chatSize = size;
      }
    } else unknown.push(el);
  }
  // No React data yet (still loading): fall back to the largest unclassified list for chat.
  if (!pick.chat && unknown.length) pick.chat = unknown[0]!;
  return pick;
}

export interface DataArrayHit {
  items: unknown[];
  depth: number;
  hasActionHandler: boolean;
}

/** Walk up from elements inside `list` until a fiber has memoizedProps.data = array matching `accept`. */
export function findDataArray(list: Element, accept: (item: unknown) => boolean): DataArrayHit | null {
  const starts: Element[] = [list];
  const firstRows = list.querySelectorAll(':scope > *, :scope > * > *');
  for (let i = 0; i < Math.min(firstRows.length, 6); i++) starts.push(firstRows[i]!);
  for (const start of starts) {
    let f = getFiber(start);
    for (let depth = 0; f && depth < TIKTOK.fiberMaxDepth; depth++, f = f.return) {
      const data = f.memoizedProps?.data;
      if (Array.isArray(data) && data.length > 0 && data.slice(0, 5).some(accept)) {
        const parentProps = f.return?.memoizedProps ?? {};
        const hasActionHandler = typeof (f.memoizedProps as Record<string, unknown>).actionHandler === 'function' ||
          typeof (parentProps as Record<string, unknown>).actionHandler === 'function';
        return { items: data, depth, hasActionHandler };
      }
    }
  }
  return null;
}

function messageOf(item: unknown): Record<string, unknown> | null {
  if (!item || typeof item !== 'object') return null;
  const props = (item as { props?: Record<string, unknown> }).props;
  const m = props?.message ?? (item as Record<string, unknown>).message;
  return m && typeof m === 'object' ? (m as Record<string, unknown>) : null;
}

export const isChatItem = (item: unknown): boolean => {
  const m = messageOf(item);
  return !!m && m.id != null && (typeof m.comment === 'string' || typeof m.content === 'string');
};

/** Collect every string under a value (badge objects vary), bounded. */
export function flattenStrings(v: unknown, out: string[] = [], depth = 0): string[] {
  if (out.length > 30 || depth > 4 || v == null) return out;
  if (typeof v === 'string') {
    if (v.length > 0 && v.length < 60 && !/^https?:/.test(v)) out.push(v);
  } else if (Array.isArray(v)) {
    for (const x of v) flattenStrings(x, out, depth + 1);
  } else if (typeof v === 'object') {
    for (const x of Object.values(v as Record<string, unknown>)) flattenStrings(x, out, depth + 1);
  }
  return out;
}

const str = (v: unknown): string | undefined => (v == null ? undefined : String(v));

export function toRawChat(item: unknown): RawChatMessage | null {
  const m = messageOf(item);
  if (!m || m.id == null) return null;
  const comment = str(m.comment) ?? str(m.content) ?? '';
  const createTime = Number(m.createTime ?? m.create_time ?? 0);
  const badgeStrings = flattenStrings(m.badges);
  const badges = Array.isArray(m.badges)
    ? (m.badges as Record<string, unknown>[])
        .filter((b) => b && typeof b === 'object' && typeof b.text === 'string')
        .map((b) => ({ type: typeof b.type === 'number' ? b.type : undefined, text: String(b.text), tooltip: typeof b.tooltipText === 'string' ? b.tooltipText.slice(0, 200) : undefined }))
    : undefined;
  const user = (m.user ?? {}) as Record<string, unknown>;
  const hostHint =
    m.isHost === true || m.is_host === true || m.isAnchor === true || user.isAnchor === true || undefined;
  return {
    id: String(m.id),
    userId: str(m.userId) ?? str(m.user_id) ?? str(user.id) ?? '',
    nickName: str(m.nickName) ?? str(m.nickname) ?? str(user.nickname) ?? '',
    username: str(m.username) ?? str(m.uniqueId) ?? str(user.username),
    comment,
    createTime: createTime > 0 && createTime < 1e12 ? createTime * 1000 : createTime,
    type: m.type as string | number | undefined,
    badgeStrings,
    badges,
    hostHint,
  };
}

/** Feed items (purchases, add-to-cart, views): React elements with props.item. */
export const isFeedItem = (item: unknown): boolean => {
  const props = (item as { props?: Record<string, unknown> } | null)?.props;
  return !!props && typeof props.item === 'object' && props.item !== null;
};

export function toRawActivity(item: unknown, i: number, feed: RawActivityItem['feed']): RawActivityItem | null {
  const it = (item as { props?: { item?: Record<string, unknown> } }).props?.item;
  if (!it) return null;
  const num = (v: unknown) => (v == null || v === '' ? undefined : Number(v));
  const nick = str(it.nickName) ?? str(it.nickname);
  const type = str(it.type);
  const pIdx = num(it.productIndex);
  const price = str(it.productPrice);
  const ct = num(it.createTime);
  const verb = type?.startsWith('order') ? 'made a purchase' : type?.startsWith('add_to_cart') ? 'added to cart' : type?.startsWith('open_product') ? 'is viewing' : type?.startsWith('request') ? 'asked to show' : type?.replace(/_filter$/, '') ?? '';
  return {
    id: str(it.id) ?? `${feed}-${type}-${str(it.userId)}-${ct ?? i}`,
    type,
    text: [nick, verb, pIdx != null ? `No.${pIdx}` : '', price ?? ''].filter(Boolean).join(' '),
    userId: str(it.userId) ?? str(it.user_id),
    nickName: nick,
    createTime: ct,
    productIndex: pIdx,
    productTitle: str(it.productTitle),
    productPrice: price,
    aggregatedCount: it.isAggregated ? num(it.aggregatedCount) : undefined,
    requestCount: num(it.requestDemoCount),
    feed,
  };
}

/** Smallest element whose text contains both stats anchor labels. Cached by caller. */
export function findStatsPanel(doc: Document): Element | null {
  const [a, b] = TIKTOK.statsAnchorLabels;
  const candidates = Array.from(doc.querySelectorAll('div, section'));
  let best: Element | null = null;
  let bestLen = Infinity;
  for (const el of candidates) {
    const t = textOf(el);
    if (t.length < bestLen && t.includes(a) && t.includes(b)) {
      best = el;
      bestLen = t.length;
    }
  }
  // The smallest block may cut off the suggestion line; climb until we include GMV too.
  while (best && !textOf(best).includes('GMV') && best.parentElement) best = best.parentElement;
  return best;
}

/** Suggestion line can sit outside the stats block; find it separately. */
export function findSuggestionText(doc: Document): string | null {
  const els = Array.from(doc.querySelectorAll('div, span, p'));
  for (const el of els) {
    if (el.childElementCount > 3) continue;
    const t = textOf(el).trim();
    if (t.startsWith(TIKTOK.suggestionLabel) && t.length < 300) {
      // "Suggestion\nPin product No. 1 to increase sales!\nPin now" -> keep the advice line only
      const lines = t.split(/\n+/).map((l) => l.trim()).filter(Boolean);
      const advice = lines[0]!.length > TIKTOK.suggestionLabel.length + 2 ? lines[0]!.slice(TIKTOK.suggestionLabel.length) : lines[1];
      return advice ? `${TIKTOK.suggestionLabel}: ${advice.replace(/^[:\s]+/, '')}` : null;
    }
  }
  return null;
}

const isPinButton = (b: Element) => /^(Pin|Unpin)$/.test(textOf(b).trim());

/** The card around a Pin/Unpin button: widen until the next parent would hold a second button. */
function cardOf(btn: Element): Element {
  let card: Element = btn;
  while (card.parentElement) {
    const p = card.parentElement;
    if (Array.from(p.querySelectorAll('button')).filter(isPinButton).length > 1) break;
    card = p;
  }
  return card;
}

/** Products from React state (full loaded list, not only the visible cards), plus visible card text for live stats. */
export function readProducts(doc: Document): { products: RawProduct[]; source: 'fiber' | 'dom' | 'none' } {
  const buttons = Array.from(doc.querySelectorAll('button')).filter(isPinButton);
  const cards = buttons.map((b) => ({ el: cardOf(b), unpin: textOf(b).trim() === TIKTOK.productUnpinText }));
  const cardText = (title: string) => cards.find((c) => textOf(c.el).includes(title));

  // React state: walk up from a Pin button to a prop `items` holding product cards.
  let items: Record<string, unknown>[] | null = null;
  if (buttons[0]) {
    let f = getFiber(buttons[0]);
    for (let d = 0; f && d < TIKTOK.productsFiberMaxDepth && !items; d++, f = f.return) {
      const v = f.memoizedProps?.items;
      if (Array.isArray(v) && v.some((x) => (x as Record<string, unknown>)?.type === 'product-card')) items = v as Record<string, unknown>[];
    }
  }
  if (items) {
    const out: RawProduct[] = [];
    const seen = new Set<string>();
    for (const it of items) {
      if (it.type !== 'product-card') continue;
      const data = it.data as Record<string, unknown> | undefined;
      const p = data?.product as Record<string, unknown> | undefined;
      if (!p) continue;
      const productId = String(p.product_id ?? it.id ?? '');
      const pinnedSlot = Number(data?.index) === -1; // pinned product is shown again in a top slot
      const key = productId + (pinnedSlot ? ':pinned' : '');
      if (seen.has(key)) continue;
      seen.add(key);
      const title = String(p.title ?? '');
      const fs = p.flash_sale as Record<string, unknown> | undefined;
      const card = cardText(title);
      out.push({
        key,
        text: card ? textOf(card.el).slice(0, 800) : '',
        hasUnpin: pinnedSlot || p.isPined === true || !!card?.unpin,
        data: {
          productId,
          title,
          price: str(p.format_available_price),
          originalPrice: str(p.format_origin_price),
          stock: p.stock_num != null ? Number(p.stock_num) : undefined,
          pinned: pinnedSlot || p.isPined === true,
          flashSale: fs
            ? { status: Number(fs.status), beginTime: Number(fs.begin_time) || undefined, endTime: Number(fs.end_time) || undefined, price: str(fs.format_activity_price) }
            : undefined,
        },
      });
    }
    // A pinned product appears twice (pinned slot + its place in the list). Keep one, marked pinned.
    const pinnedIds = new Set(out.filter((x) => x.key.endsWith(':pinned')).map((x) => x.data!.productId));
    const merged = out.filter((x) => !(pinnedIds.has(x.data!.productId) && !x.key.endsWith(':pinned')));
    return { products: merged, source: 'fiber' };
  }
  if (cards.length) {
    return { products: cards.map((c, i) => ({ key: `p${i}`, text: textOf(c.el).slice(0, 1200), hasUnpin: c.unpin })), source: 'dom' };
  }
  return { products: [], source: 'none' };
}
