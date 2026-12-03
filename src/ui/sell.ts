// Sell-first data shared by the side panel and the dashboard windows.
import { useMemo } from 'react';
import type { Product } from '../adapters/types';
import type { PanelState } from '../shared/protocol';
import type { Cues, ItemId } from '../core/shared';
import { basicAlerts, buyerCallouts, cartHoldersFor, pinnedProduct } from '../core/insights/basic';
import { buildCatalog, productMatcher, viewerRequests } from '../core/insights/requests';
import { chatMood, type Mood, type MoodReading } from '../core/insights/sentiment';
import { moodSuggestions, SUGGESTION_TTL_MS } from '../core/insights/suggestions';
import { makeLabeler, type Labeler } from '../core/products/label';

/** One suggestion card. Driven by chat mood (core/insights/suggestions.ts). */
export interface SayNext {
  /** Stable item id (see core/shared ItemId). */
  id: ItemId;
  cues: Cues;
  kind: 'mood' | 'nudge';
  mood: Mood | 'sales';
  title: string;
  meta: string;
  quotes: string[];
  /** When the suggestion appeared (latest triggering comment) and when it disappears. */
  shownAt: number;
  expiresAt: number;
}

/** Suggestions and buyer call-outs stay up this long after their latest triggering comment. */
export const SAY_NEXT_TTL_MS = SUGGESTION_TTL_MS;

function matcherFor(s: PanelState) {
  const catalog = buildCatalog(s.products, s.activity);
  return { catalog, matcher: productMatcher(catalog), label: makeLabeler(catalog) };
}

/** Claude's suggestions follow the same 15s rule, counted from the run that produced them. */
function aiSayNext(s: PanelState, now: number): SayNext[] {
  const ins = s.ai?.insight;
  if (!ins || now - ins.at >= SUGGESTION_TTL_MS + (s.ai?.llm.intervalSec ?? 10) * 1000) return [];
  return ins.suggestions
    .map((x): SayNext => {
      const id = 'ai:' + x.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60);
      return {
        id,
        cues: { productIds: x.productNo != null ? s.products.filter((p) => p.index === x.productNo).map((p) => p.id) : [], keywords: [], userNames: [] },
        kind: x.mood === 'sales' ? 'nudge' : 'mood',
        mood: x.mood,
        title: x.title,
        meta: `Claude · ${x.why}`,
        quotes: x.quote ? [x.quote] : [],
        shownAt: ins.at,
        // Kept up until the next run can replace it, then the usual 15s.
        expiresAt: ins.at + SUGGESTION_TTL_MS + (s.ai?.llm.intervalSec ?? 10) * 1000,
      };
    })
    .filter((x) => ins.at > (s.done[x.id]?.at ?? 0));
}

export function buildSayNext(s: PanelState, now: number, pin: Product | undefined, mood?: MoodReading, label?: Labeler): SayNext[] {
  const m4 = matcherFor(s);
  const reading = mood ?? chatMood(s.messages, now, m4.matcher, undefined, s.ai?.tags);
  let lastCartAt = 0;
  if (pin?.index != null) for (const m of s.messages) if (m.cartProductNos?.includes(pin.index)) lastCartAt = Math.max(lastCartAt, m.createdAt);
  const list = moodSuggestions(reading, {
    now,
    done: s.done,
    pinnedNo: pin?.index,
    label: label ?? m4.label,
    cartHolders: pin?.index != null ? { count: cartHoldersFor(pin.index, s.messages, now), lastAt: lastCartAt, flashEndsInSec: pin.flashSale?.endsInSec } : undefined,
  });
  const rules = list.map((x): SayNext => ({
    id: x.id,
    cues: { productIds: x.productNo != null ? s.products.filter((p) => p.index === x.productNo).map((p) => p.id) : [], keywords: [], userNames: [] },
    kind: x.mood === 'sales' ? 'nudge' : 'mood',
    mood: x.mood,
    title: x.title,
    meta: x.meta,
    quotes: x.example ? [x.example] : [],
    shownAt: x.shownAt,
    expiresAt: x.expiresAt,
  }));
  // Claude first (it reads context), then the rule-based ones it didn't already cover; three at most.
  const ai = aiSayNext(s, now).slice(0, 2);
  const seen = new Set(ai.map((x) => x.mood));
  return [...ai, ...rules.filter((r) => !seen.has(r.mood))].slice(0, 3);
}

export function useDerived(s: PanelState, now: number) {
  return useMemo(() => {
    const pin = pinnedProduct(s.products);
    // Live countdown between product refreshes.
    if (pin?.flashSale?.endsAt) pin.flashSale.endsInSec = Math.max(0, Math.round((pin.flashSale.endsAt - now) / 1000));
    const alerts = basicAlerts(s.stats, s.statsHistory, s.products, now);
    const { catalog, matcher, label } = matcherFor(s);
    const mood = chatMood(s.messages, now, matcher, undefined, s.ai?.tags);
    const sayNext = buildSayNext(s, now, pin, mood, label);
    const requests = viewerRequests(s.activity, now, s.done, s.messages, catalog, undefined, s.ai?.tags);
    return { pin, alerts, sayNext, mood, requests, label };
  }, [s, Math.floor(now / 1000)]);
}

/** Buyer call-outs follow the same 15s rule as suggestions. */
export function liveCallouts(s: PanelState, now: number, limit = 6) {
  return buyerCallouts(s.messages, now, undefined, 20)
    .filter((c) => now - c.at < SAY_NEXT_TTL_MS)
    .slice(0, limit)
    .map((c) => ({ ...c, expiresAt: c.at + SAY_NEXT_TTL_MS }));
}

/** "cart #9, Té Detox Limón +1" for call-outs and comment tags. */
export function cartLabel(nos: number[] | undefined, label: Labeler, more = 0): string {
  if (!nos?.length) return '';
  const extra = nos.length - 1 + more;
  return `${label(nos[0]!)}${extra > 0 ? ` +${extra}` : ''}`;
}
