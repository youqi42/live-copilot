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
  activity: Element | null;
  count: number;
}

/** Find the chat list (largest virtual list without purchase text) and the activity list. */
export function findLists(doc: Document): ListPick {
  const lists = Array.from(doc.querySelectorAll(TIKTOK.virtualList)).filter(
    // Prefer the innermost match when both selectors hit nested nodes.
    (el, _i, all) => !all.some((o) => o !== el && el.contains(o)),
  );
  let chat: Element | null = null;
  let chatSize = -1;
  let activity: Element | null = null;
  for (const el of lists) {
    const t = textOf(el).toLowerCase();
    const isActivity = TIKTOK.activityMarkers.some((m) => t.includes(m));
    const r = el.getBoundingClientRect();
    const size = r.width * r.height || el.childElementCount;
    if (isActivity) {
      if (!activity) activity = el;
      continue;
    }
    if (size > chatSize) {
      chat = el;
      chatSize = size;
    }
  }
  return { chat, activity, count: lists.length };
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
  const user = (m.user ?? {}) as Record<string, unknown>;
  const hostHint =
    m.isHost === true || m.is_host === true || m.isAnchor === true || user.isAnchor === true || undefined;
  return {
    id: String(m.id),
    userId: str(m.userId) ?? str(m.user_id) ?? str(user.id) ?? '',
    nickName: str(m.nickName) ?? str(m.nickname) ?? str(user.nickname) ?? '',
    username: str(m.username) ?? str(m.uniqueId) ?? str(user.username),
    comment,
    createTime: createTime < 1e12 ? createTime * 1000 : createTime,
    type: m.type as string | number | undefined,
    badgeStrings,
    hostHint,
  };
}

/** Activity items: accept anything with an id-ish field; text comes from the element tree or the message. */
export const isActivityItem = (item: unknown): boolean => {
  if (!item || typeof item !== 'object') return false;
  const props = (item as { props?: Record<string, unknown> }).props ?? (item as Record<string, unknown>);
  return props != null && typeof props === 'object' && Object.keys(props).length > 0;
};

export function toRawActivity(item: unknown, i: number): RawActivityItem | null {
  const m = messageOf(item) ?? ((item as { props?: Record<string, unknown> }).props ?? null);
  if (!m) return null;
  const texts = flattenStrings(m).filter((s) => s.length > 1);
  const id = str(m.id) ?? str((item as { key?: unknown }).key) ?? `idx-${i}-${texts.join('|').slice(0, 40)}`;
  return {
    id,
    text: str(m.comment) ?? str(m.content) ?? texts.slice(0, 4).join(' '),
    userId: str(m.userId) ?? str(m.user_id),
    nickName: str(m.nickName) ?? str(m.nickname),
    createTime: m.createTime != null ? Number(m.createTime) : undefined,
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
    if (t.startsWith(TIKTOK.suggestionLabel) && t.length < 200) return t;
  }
  return null;
}

/** Product cards: one card per stock line, widened until the next stock line would join. */
export function readProducts(doc: Document): RawProduct[] {
  const all = Array.from(doc.querySelectorAll('div, span, p'));
  const stockLines = all.filter((el) => {
    const t = textOf(el);
    return t.length < 80 && TIKTOK.productStockPattern.test(t) && !Array.from(el.children).some((c) => TIKTOK.productStockPattern.test(textOf(c)));
  });
  const cards: Element[] = [];
  for (const line of stockLines) {
    let card: Element = line;
    while (card.parentElement) {
      const p = card.parentElement;
      const count = stockLines.filter((s) => p.contains(s)).length;
      if (count > 1) break;
      card = p;
    }
    if (!cards.includes(card)) cards.push(card);
  }
  return cards.map((card, i) => {
    const text = textOf(card);
    const hasUnpin = Array.from(card.querySelectorAll('button, span, div')).some(
      (b) => b.childElementCount === 0 && textOf(b).trim() === TIKTOK.productUnpinText,
    );
    return { key: `p${i}`, text: text.slice(0, 1200), hasUnpin };
  });
}
