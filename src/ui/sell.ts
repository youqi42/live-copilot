// Sell-first data shared by the side panel and the dashboard windows.
import { useMemo } from 'react';
import type { Product } from '../adapters/types';
import type { PanelState } from '../shared/protocol';
import type { Cues, ItemId } from '../core/shared';
import { answeredQuestions, basicAlerts, buyerCallouts, cartHoldersFor, pinnedProduct, productIdsFor, recentQuestions, type QuestionGroup } from '../core/insights/basic';
import { mmss } from './format';
import { productRequests } from '../core/insights/requests';

/** One "Say next" item. Interim: questions + a cart nudge. The intent-tagger module adds objections and more. */
export interface SayNext {
  /** Stable item id (see core/shared ItemId). */
  id: ItemId;
  cues: Cues;
  kind: 'answer' | 'nudge';
  title: string;
  meta: string;
  quotes: string[];
  /** When the suggestion appeared (latest triggering comment) and when it disappears. */
  shownAt: number;
  expiresAt: number;
}

/** Each Say next suggestion stays up this long after its latest triggering comment. */
export const SAY_NEXT_TTL_MS = 15_000;

export function buildSayNext(s: PanelState, now: number, pin: Product | undefined): SayNext[] {
  const answered = answeredQuestions(s.done);
  const qs: QuestionGroup[] = recentQuestions(s.messages, now, 6 * 60_000, answered);
  const live = qs.filter((g) => now - g.lastAt < SAY_NEXT_TTL_MS);
  const items: SayNext[] = live.slice(0, 3).map((g) => ({
    id: g.id,
    cues: { ...g.cues, productIds: productIdsFor(g.products, s.products) },
    kind: 'answer',
    title: g.sample.length > 70 ? g.sample.slice(0, 68) + '…' : g.sample,
    meta: `${g.users.length} ${g.users.length === 1 ? 'viewer' : 'viewers'}${g.buyers ? ` · ${g.buyers} ${g.buyers === 1 ? 'buyer' : 'buyers'}` : ''}${g.products.length ? ' · No.' + g.products.join(', No.') : ''}`,
    quotes: g.samples.slice(1, 3),
    shownAt: g.lastAt,
    expiresAt: g.lastAt + SAY_NEXT_TTL_MS,
  }));
  const holders = cartHoldersFor(pin?.index, s.messages, now);
  const nudgeId = 'nudge:' + (pin?.id ?? '');
  const nudgeDoneAt = s.done[nudgeId]?.at ?? 0;
  let lastCartAt = 0;
  if (pin?.index != null) for (const m of s.messages) if (m.cartProductNos?.includes(pin.index)) lastCartAt = Math.max(lastCartAt, m.createdAt);
  if (pin && holders >= 2 && now - nudgeDoneAt > 3 * 60_000 && now - lastCartAt < SAY_NEXT_TTL_MS) {
    const nudge: SayNext = {
      id: nudgeId,
      cues: { productIds: [pin.id], keywords: ['carrito', 'cart', 'pagar', 'checkout'], userNames: [] },
      kind: 'nudge',
      title: `${holders} viewers have the pinned product in their cart`,
      meta: pin?.flashSale?.endsInSec != null ? `Flash sale ends in ${mmss(pin.flashSale.endsInSec)}, push checkout now` : 'Remind them to check out',
      quotes: [],
      shownAt: lastCartAt,
      expiresAt: lastCartAt + SAY_NEXT_TTL_MS,
    };
    items.splice(Math.min(2, items.length), 0, nudge);
  }
  return items.slice(0, 3);
}

export function useDerived(s: PanelState, now: number) {
  return useMemo(() => {
    const pin = pinnedProduct(s.products);
    // Live countdown between product refreshes.
    if (pin?.flashSale?.endsAt) pin.flashSale.endsInSec = Math.max(0, Math.round((pin.flashSale.endsAt - now) / 1000));
    const alerts = basicAlerts(s.stats, s.statsHistory, s.products, now);
    const sayNext = buildSayNext(s, now, pin);
    return { pin, alerts, sayNext };
  }, [s, Math.floor(now / 1000)]);
}


/** Buyer call-outs follow the same 15s rule as Say next. */
export function liveCallouts(s: PanelState, now: number, limit = 6) {
  return buyerCallouts(s.messages, now, undefined, 20)
    .filter((c) => now - c.at < SAY_NEXT_TTL_MS)
    .slice(0, limit)
    .map((c) => ({ ...c, expiresAt: c.at + SAY_NEXT_TTL_MS }));
}

export function liveRequests(s: PanelState, now: number) {
  return productRequests(s.activity, now, s.done);
}
