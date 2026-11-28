// Interim insights computed straight from adapter data. Pure functions, unit-tested.
// The Insights and Intent-tagger modules replace or extend these; keep the signatures stable.

import type { ActivityEvent, ChatMessage, LiveStats, Product } from '../../adapters/types';
import type { Cues, ItemId } from '../shared';
import { makeLabeler } from '../products/label';

export const MIN = 60_000;

export interface StatsSample {
  at: number;
  gmv?: number;
  viewers?: number;
  itemsSold?: number;
}

/** % change of a stat between now and `windowMs` ago (null when unknown). */
export function statChange(history: StatsSample[], key: 'gmv' | 'viewers' | 'itemsSold', windowMs: number, now = Date.now()): number | null {
  const withKey = history.filter((s) => s[key] != null);
  const last = withKey.at(-1);
  if (!last) return null;
  const past = [...withKey].reverse().find((s) => s.at <= now - windowMs);
  if (!past || !past[key]) return null;
  return (last[key]! - past[key]!) / past[key]!;
}

export interface ProductDemand {
  productNo: number;
  title?: string;
  views: number;
  carts: number;
  purchases: number;
  /** Purchases in the previous window, for the trend arrow. */
  prevPurchases: number;
  prevActivity: number;
  /** Weighted interest: views 1, carts 3, purchases 5. */
  score: number;
  trend: 'up' | 'flat' | 'down';
  /** Unique viewers mentioning it in chat (filled by the product dictionary later). */
  mentions?: number;
}

/** Views, add-to-carts and purchases per product number in the last window vs the one before. */
export function demandByProduct(activity: ActivityEvent[], now = Date.now(), windowMs = 10 * MIN): ProductDemand[] {
  const map = new Map<number, ProductDemand>();
  const get = (no: number, title?: string) => {
    let d = map.get(no);
    if (!d) map.set(no, (d = { productNo: no, title, views: 0, carts: 0, purchases: 0, prevPurchases: 0, prevActivity: 0, score: 0, trend: 'flat' }));
    if (!d.title && title) d.title = title;
    return d;
  };
  for (const e of activity) {
    if (e.productNo == null) continue;
    const age = now - e.createdAt;
    if (age < 0 || age > 2 * windowMs) continue;
    const d = get(e.productNo, e.productTitle);
    const n = e.count ?? 1;
    if (age <= windowMs) {
      if (e.kind === 'product_view') d.views += n;
      else if (e.kind === 'add_to_cart') d.carts += n;
      else if (e.kind === 'purchase') d.purchases += 1;
    } else {
      if (e.kind === 'purchase') d.prevPurchases += 1;
      if (e.kind === 'product_view' || e.kind === 'add_to_cart' || e.kind === 'purchase') d.prevActivity += e.kind === 'product_view' ? n : e.kind === 'add_to_cart' ? 3 * n : 5;
    }
  }
  const out = [...map.values()];
  for (const d of out) {
    d.score = d.views + 3 * d.carts + 5 * d.purchases;
    d.trend = d.score > d.prevActivity * 1.25 + 2 ? 'up' : d.score < d.prevActivity * 0.75 - 2 ? 'down' : 'flat';
  }
  return out.filter((d) => d.score > 0).sort((a, b) => b.score - a.score);
}

const QUESTION_START = /^(c[uú]ando|c[oó]mo|cu[aá]nto|cu[aá]l|d[oó]nde|qu[eé]|hay|tienen|tiene|puedo|se puede|sirve|funciona|es |viene|llega|when|how|what|where|which|is |are |does|do |can |will |any )/i;

/** Rough question test until the intent tagger lands. */
export function looksLikeQuestion(text: string): boolean {
  const t = text.trim();
  if (t.length < 4) return false;
  return t.includes('?') || t.includes('¿') || QUESTION_START.test(t.toLowerCase());
}

export interface QuestionGroup {
  /** Stable item id: 'q:' + key. */
  id: ItemId;
  key: string;
  /** Product ids are empty here; callers that know the catalog fill them (see cuesFor). */
  cues: Cues;
  sample: string;
  samples: string[];
  users: string[];
  buyers: number;
  lastAt: number;
  products: number[];
}

/** Interim "Answer next": recent questions grouped by a loose text key, ranked by unique viewers (buyers x2). */
export function recentQuestions(messages: ChatMessage[], now = Date.now(), windowMs = 6 * MIN, answeredAfter?: Map<string, number>): QuestionGroup[] {
  const groups = new Map<string, QuestionGroup>();
  for (const m of messages) {
    if (m.isHost || m.isPreset || now - m.createdAt > windowMs || !looksLikeQuestion(m.text)) continue;
    const key = questionKey(m.text);
    const answeredAt = answeredAfter?.get(key);
    if (answeredAt && m.createdAt <= answeredAt) continue;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { id: 'q:' + key, key, cues: { productIds: [], keywords: key.split(' ').filter(Boolean), userNames: [] }, sample: m.text, samples: [], users: [], buyers: 0, lastAt: 0, products: [] }));
    if (!g.users.includes(m.userId)) {
      g.users.push(m.userId);
      if (m.nickname && g.cues.userNames.length < 5) g.cues.userNames.push(m.nickname);
      if (m.badges.length) g.buyers++;
      if (g.samples.length < 3) g.samples.push(m.text);
    }
    g.lastAt = Math.max(g.lastAt, m.createdAt);
    for (const no of m.text.match(/(?:no\.?|#|n[uú]mero)\s*(\d{1,3})/gi) ?? []) {
      const n = Number(no.replace(/\D/g, ''));
      if (!g.products.includes(n)) g.products.push(n);
    }
  }
  const score = (g: QuestionGroup) => g.users.length + g.buyers;
  return [...groups.values()].sort((a, b) => score(b) - score(a) || b.lastAt - a.lastAt);
}

const STOP = new Set('el la los las de del un una y o que se me te lo le es en por para con al ya si no mi tu su a the a an to of is it and or for in on my'.split(' '));

/** Loose grouping key: lowercase, no accents/punctuation, stopwords dropped, first 4 content words sorted. */
export function questionKey(text: string): string {
  const words = text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/(.)\1{2,}/g, '$1'))
    .filter((w) => w.length > 1 && !STOP.has(w));
  return words.slice(0, 4).sort().join(' ') || text.toLowerCase().slice(0, 20);
}

export interface BuyerCallout {
  /** Stable item id: 'buyer:' + userId. */
  id: ItemId;
  cues: Cues;
  userId: string;
  nickname: string;
  text: string;
  at: number;
  cartProductNos?: number[];
  purchaseCount?: number;
  isCustomer: boolean;
}

/** High-intent viewers (in cart, regulars, past customers) with their latest real comment. Questions first. */
export function buyerCallouts(messages: ChatMessage[], now = Date.now(), windowMs = 6 * MIN, limit = 6): BuyerCallout[] {
  const byUser = new Map<string, BuyerCallout & { q: boolean }>();
  for (const m of messages) {
    if (m.isHost || m.isPreset || now - m.createdAt > windowMs || !m.badges.length) continue;
    const q = looksLikeQuestion(m.text);
    const prev = byUser.get(m.userId);
    if (prev && prev.q && !q) continue; // keep their question over a later non-question
    byUser.set(m.userId, {
      id: 'buyer:' + m.userId,
      cues: { productIds: [], keywords: questionKey(m.text).split(' ').filter(Boolean), userNames: [m.nickname] },
      userId: m.userId,
      nickname: m.nickname,
      text: m.text,
      at: m.createdAt,
      cartProductNos: m.cartProductNos,
      purchaseCount: m.purchaseCount,
      isCustomer: m.badges.includes('bought_this_live'),
      q,
    });
  }
  return [...byUser.values()]
    .sort((a, b) => Number(b.q) - Number(a.q) || Number(!!b.cartProductNos) - Number(!!a.cartProductNos) || b.at - a.at)
    .slice(0, limit)
    .map(({ q: _q, ...rest }) => rest);
}

export function recentPurchases(activity: ActivityEvent[], limit = 6): ActivityEvent[] {
  return activity.filter((a) => a.kind === 'purchase').slice(-limit).reverse();
}

/** Viewers with the pinned product in their cart, from chat badges in the last window. */
export function cartHoldersFor(productNo: number | undefined, messages: ChatMessage[], now = Date.now(), windowMs = 15 * MIN): number {
  if (productNo == null) return 0;
  const users = new Set<string>();
  for (const m of messages) if (now - m.createdAt <= windowMs && m.cartProductNos?.includes(productNo)) users.add(m.userId);
  return users.size;
}

export function pinnedProduct(products: Product[]): Product | undefined {
  return products.find((p) => p.pinned);
}

export function gmvPerMinute(history: StatsSample[], windowMs = 5 * MIN, now = Date.now()): number | null {
  const ch = history.filter((s) => s.gmv != null);
  const last = ch.at(-1);
  const past = [...ch].reverse().find((s) => s.at <= now - windowMs);
  if (!last || !past) return null;
  return (last.gmv! - past.gmv!) / ((last.at - past.at) / MIN);
}

export function toSample(s: LiveStats): StatsSample {
  return { at: s.at, gmv: s.gmv, viewers: s.viewers, itemsSold: s.itemsSold };
}

export interface Alert {
  id: string;
  level: 'critical' | 'warning' | 'info';
  text: string;
}

/** Interim alerts from stats and products. The Insights module adds chat-based ones (checkout, audio, troll wave). */
export function basicAlerts(stats: LiveStats | null, history: StatsSample[], products: Product[], now = Date.now()): Alert[] {
  const out: Alert[] = [];
  const v = statChange(history, 'viewers', 3 * MIN, now);
  if (v != null && v <= -0.08) out.push({ id: 'viewers-drop', level: 'warning', text: `Viewers down ${Math.round(-v * 100)}% in 3 min` });
  const gmvSamples = history.filter((s) => s.gmv != null && s.at >= now - 4 * MIN);
  const oldest = gmvSamples[0];
  const newest = gmvSamples.at(-1);
  if (oldest && newest && newest.at - oldest.at >= 3.5 * MIN && newest.gmv === oldest.gmv) out.push({ id: 'gmv-flat', level: 'warning', text: 'Sales stalled: GMV flat for 4 min' });
  const pin = pinnedProduct(products);
  if (pin?.flashSale?.status === 'ended') out.push({ id: 'flash-ended', level: 'critical', text: `Flash sale ended on pinned ${pinLabel(pin, products)}` });
  else if (pin?.lowStock && pin.stock != null) out.push({ id: 'low-stock', level: 'warning', text: `Pinned ${pinLabel(pin, products)} low: ${pin.stock} left` });
  if (stats?.platformSuggestion) {
    const L = makeLabeler(products.filter((p) => p.index != null).map((p) => ({ no: p.index!, title: p.title })));
    const text = stats.platformSuggestion.replace(/\bNo\.?\s*(\d{1,3})\b/gi, (_m, n: string) => L(Number(n)));
    out.push({ id: 'tiktok-suggestion', level: 'info', text: `TikTok: ${text}` });
  }
  return out;
}

/** Fills cue product ids from product numbers using the current catalog. */
export function productIdsFor(nos: number[], products: Product[]): string[] {
  const out: string[] = [];
  for (const no of nos) {
    const p = products.find((x) => x.index === no);
    if (p && !out.includes(p.id)) out.push(p.id);
  }
  return out;
}

/** Converts the shared done map to the per-question "answered at" map recentQuestions takes. */
export function answeredQuestions(done: Record<ItemId, { at: number }>): Map<string, number> {
  const m = new Map<string, number>();
  for (const [id, r] of Object.entries(done)) if (id.startsWith('q:')) m.set(id.slice(2), r.at);
  return m;
}

function pinLabel(pin: Product, products: Product[]): string {
  const L = makeLabeler(products.filter((p) => p.index != null).map((p) => ({ no: p.index!, title: p.title })));
  return pin.index != null ? L(pin.index, pin.title) : L.nameOf(null, pin.title) ?? 'product';
}
