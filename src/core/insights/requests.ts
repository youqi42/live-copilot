// Viewer requests from chat, grouped by type and product: product questions, restock, price/deal,
// coupon/checkout problems, shipping, how to use, giveaway, shout-outs, "show me".
// Products are found by number ("No.9", "el 9") or title words. TikTok's "Ask to show"
// (requests_filter) is added as an extra signal. Each group stays up REQUEST_TTL_MS after its latest ask.

import type { ActivityEvent, ChatMessage, Product } from '../../adapters/types';
import type { ItemId } from '../shared';
import { looksLikeQuestion } from './basic';
import type { TagMap } from '../ai/types';

export const REQUEST_TTL_MS = 2 * 60_000;
/** Show the countdown only in the last 15 seconds. */
export const REQUEST_COUNTDOWN_MS = 15_000;

export type RequestType = 'checkout' | 'restock' | 'shipping' | 'howto' | 'price' | 'giveaway' | 'shoutout' | 'show' | 'product';

export const REQUEST_LABELS: Record<RequestType, string> = {
  checkout: "Can't buy / coupon",
  restock: 'Restock',
  shipping: 'Shipping',
  howto: 'How to use',
  price: 'Price / deal',
  giveaway: 'Giveaway',
  shoutout: 'Say hi',
  show: 'Show it',
  product: 'Question',
};

export interface ViewerRequest {
  /** 'req:p:<productNo>' for a product (all request types about it), 'req:<type>' otherwise. */
  id: ItemId;
  /** Main type: the most common one in the group. */
  type: RequestType;
  /** Every type seen in the group, most common first. */
  types: RequestType[];
  productNo?: number;
  title?: string;
  /** Distinct viewers asking in chat. */
  chatAsks: number;
  /** "Ask to show" taps (sum of requestDemoCount). */
  askToShow: number;
  /** chatAsks + askToShow, for ranking. */
  asks: number;
  names: string[];
  /** Up to 3 chat asks, newest first. */
  samples: string[];
  firstAt: number;
  lastAt: number;
  expiresAt: number;
}
/** @deprecated use ViewerRequest */
export type ProductRequest = ViewerRequest;

export interface CatalogEntry {
  no: number;
  title: string;
}

/** Product numbers and titles known so far: loaded product cards plus titles seen in the activity feeds. */
export function buildCatalog(products: Product[], activity: ActivityEvent[]): CatalogEntry[] {
  const byNo = new Map<number, string>();
  for (const p of products) if (p.index != null && p.title) byNo.set(p.index, p.title);
  for (const e of activity) if (e.productNo != null && e.productTitle && !byNo.has(e.productNo)) byNo.set(e.productNo, e.productTitle);
  return [...byNo].map(([no, title]) => ({ no, title }));
}

const norm = (t: string) =>
  t
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ');

/** Words that say nothing about which product it is. */
const GENERIC = new Set(
  'bella all natural pack packs grams gramos gram oz sobres sobre caps capsules capsulas count piece pieces set kit with for and the para con del las los una uno dos tres refreshing support balanced routine supplement suplemento flavor sabor drink mix'.split(' '),
);

/** A few Spanish/English pairs so "fresa" finds "Strawberry" and the other way round. */
const SYNONYMS: Record<string, string[]> = {
  strawberry: ['fresa', 'fresas'], fresa: ['strawberry'],
  collagen: ['colageno'], colageno: ['collagen'],
  pineapple: ['pina'], pina: ['pineapple'],
  lemon: ['limon'], limon: ['lemon'],
  probiotic: ['probiotico', 'probioticos'], probiotico: ['probiotic'],
  gummies: ['gomitas'], gomitas: ['gummies'],
  cleanse: ['limpieza', 'detox'], detox: ['cleanse'],
  mango: ['mango'], coffee: ['cafe'], cafe: ['coffee'], tea: ['te'], vitamin: ['vitamina', 'vitaminas'], vitamina: ['vitamin'],
};

const words = (t: string) => norm(t).split(/\s+/).filter((w) => w.length >= 4 && !/^\d+$/.test(w) && !GENERIC.has(w));
const stem = (w: string) => w.slice(0, 6);

export interface ProductMatcher {
  match(text: string): number | null;
}

/** Finds which product number a chat message is about. Explicit numbers win; then title words (rarer words weigh more). */
export function productMatcher(catalog: CatalogEntry[]): ProductMatcher {
  const nos = new Set(catalog.map((c) => c.no));
  const df = new Map<string, number>();
  const prodStems = catalog.map((c) => {
    const st = new Set<string>();
    for (const w of words(c.title)) {
      st.add(stem(w));
      for (const s of SYNONYMS[w] ?? []) st.add(stem(s));
    }
    for (const s of st) df.set(s, (df.get(s) ?? 0) + 1);
    return { no: c.no, st };
  });
  return {
    match(text: string) {
      const t = norm(text.replace(/#\s*(\d)/g, ' no $1'));
      const num = t.match(/(?:^|\s)(?:no|n|num|numero|nro|#|el|la|del|producto|item)\s*(\d{1,3})(?!\d)/) ?? t.match(/^\s*(\d{1,3})\s*$/);
      if (num) {
        const n = Number(num[1]);
        if (nos.has(n) || !catalog.length) return n;
      }
      const ms = new Set(words(text).map(stem));
      let best: number | null = null;
      let bestScore = 0;
      let tie = false;
      for (const p of prodStems) {
        let score = 0;
        for (const s of ms) if (p.st.has(s)) score += 1 / (df.get(s) ?? 1);
        if (score > bestScore + 1e-9) {
          best = p.no;
          bestScore = score;
          tie = false;
        } else if (score > 0 && Math.abs(score - bestScore) < 1e-9) tie = true;
      }
      // Ambiguous words shared by several products ("colon") only count when one product clearly wins.
      return best != null && !tie && bestScore >= 0.5 ? best : null;
    },
  };
}

const TYPE_RULES: [RequestType, RegExp][] = [
  ['checkout', /\b(no (me )?deja (comprar|pagar)|no puedo (comprar|pagar)|cupon\w* no|codigo no|no (me )?aparece|error|checkout|can'?t (buy|pay|checkout)|coupon (doesn'?t|not)|no (me )?sale el (cupon|descuento))\b/],
  ['restock', /\b(agotad\w*|se acabo|ya no hay|vuelve|regresa|restock|sold out|out of stock|cuando (hay|habra|tendran)|reponen)\b/],
  ['shipping', /\b(envio|envian|llega|llegan|llego|shipping|ship|delivery|entrega|rastreo|tracking|mi pedido|my order)\b/],
  ['howto', /\b(como se (toma|usa|aplica|prepara)|como (lo|la) (tomo|uso)|cuantas? (veces|al dia)|sirve para|para que sirve|efectos?|embarazada|how (to|do i) (use|take)|side effects?)\b/],
  ['price', /\b(precio|cuanto (cuesta|sale|vale|es)|cuanto\??$|descuento|oferta|promo\w*|cupon\w*|codigo|2x1|deal|price|how much|discount|coupon)\b/],
  ['giveaway', /\b(sorteo|giveaway|ganador\w*|gane|regalo|rifa|winner)\b/],
  ['shoutout', /\b(saludame|saluda(me|n)?|saludos? (para|a)|un saludo|mandame un saludo|shout ?out|say hi)\b/],
  ['show', /\b(muestra\w*|ensena\w*|mostrar|show (me|it|us)|let me see|a ver el|ver el)\b/],
];

/** Request type for a chat message, or null when it is not a request. */
export function requestType(text: string): RequestType | null {
  const t = norm(text).replace(/\s+/g, ' ').trim();
  for (const [type, re] of TYPE_RULES) if (re.test(t)) return type;
  return null;
}

/** A product mention counts as a request when it is a question or has a request type. */
export function isProductAsk(text: string): boolean {
  return looksLikeQuestion(text) || requestType(text) != null || /\b(quiero|quisiera|queremos|link|enlace|want)\b/.test(norm(text));
}

/** Types that make sense without a product (everything else needs a product to be listed). */
const STANDALONE: RequestType[] = ['checkout', 'shipping', 'giveaway', 'shoutout', 'restock', 'price'];

/** Open viewer requests, most asked first. A Done record hides asks made before it. */
export function viewerRequests(
  activity: ActivityEvent[],
  now = Date.now(),
  done: Record<ItemId, { at: number }> = {},
  messages: ChatMessage[] = [],
  catalog: CatalogEntry[] = [],
  ttlMs = REQUEST_TTL_MS,
  /** On-device tags by message id. A tag replaces the keyword request type; untagged messages use keywords. */
  tags?: TagMap,
): ViewerRequest[] {
  const map = new Map<string, ViewerRequest & { users: Set<string> }>();
  const titleOf = new Map(catalog.map((c) => [c.no, c.title]));
  const keyOf = (type: RequestType, no?: number) => (no != null ? `req:p:${no}` : `req:${type}`);
  const typeCount = new Map<string, Map<RequestType, number>>();
  const get = (type: RequestType, no: number | undefined, at: number, title?: string) => {
    const id = keyOf(type, no);
    let r = map.get(id);
    if (!r) map.set(id, (r = { id, type, types: [], productNo: no, title: title ?? (no != null ? titleOf.get(no) : undefined), chatAsks: 0, askToShow: 0, asks: 0, names: [], samples: [], firstAt: at, lastAt: 0, expiresAt: 0, users: new Set() }));
    const tc = typeCount.get(id) ?? new Map<RequestType, number>();
    typeCount.set(id, tc.set(type, (tc.get(type) ?? 0) + 1));
    r.firstAt = Math.min(r.firstAt, at);
    r.lastAt = Math.max(r.lastAt, at);
    if (!r.title && title) r.title = title;
    return r;
  };
  const fresh = (id: string, at: number) => now - at < ttlMs && at > (done[id]?.at ?? 0);

  const matcher = productMatcher(catalog);
  for (const m of messages) {
    if (m.isHost || m.isPreset || now - m.createdAt >= ttlMs) continue;
    const tag = tags?.[m.id];
    let type: RequestType | null = tag ? (tag.intent === 'none' || tag.intent === 'product' ? null : tag.intent) : requestType(m.text);
    // Products are still found by the matcher (numbers and title words); the model never picks one, so ties stay unassigned.
    const no = matcher.match(m.text) ?? undefined;
    if (no != null && !type && (tag ? tag.intent === 'product' || isProductAsk(m.text) : isProductAsk(m.text))) type = 'product';
    if (!type || (no == null && !STANDALONE.includes(type))) continue;
    // Shout-outs and giveaway questions are never about a product.
    const pno = type === 'shoutout' || type === 'giveaway' ? undefined : no;
    if (!fresh(keyOf(type, pno), m.createdAt)) continue;
    const r = get(type, pno, m.createdAt);
    if (!r.users.has(m.userId)) {
      r.users.add(m.userId);
      r.chatAsks++;
      if (m.nickname && !r.names.includes(m.nickname)) r.names.push(m.nickname);
    }
    r.samples = [m.text, ...r.samples.filter((x) => x !== m.text)].slice(0, 3);
  }
  for (const e of activity) {
    if (e.kind !== 'request' || e.productNo == null || !fresh(keyOf('show', e.productNo), e.createdAt)) continue;
    const r = get('show', e.productNo, e.createdAt, e.productTitle);
    r.askToShow += e.count ?? 1;
    if (e.nickname && !r.names.includes(e.nickname)) r.names.push(e.nickname);
  }
  const out: ViewerRequest[] = [];
  for (const { users: _u, ...r } of map.values()) {
    r.types = [...(typeCount.get(r.id) ?? new Map<RequestType, number>())].sort((a, b) => b[1] - a[1]).map(([t]) => t);
    r.type = r.types.find((t) => t !== 'product') ?? r.types[0] ?? r.type;
    r.asks = r.chatAsks + r.askToShow;
    r.expiresAt = r.lastAt + ttlMs;
    out.push(r);
  }
  // Product-specific first (the person's focus), then by how many asked.
  return out.sort((a, b) => Number(b.productNo != null) - Number(a.productNo != null) || b.asks - a.asks || b.lastAt - a.lastAt);
}

/** @deprecated use viewerRequests */
export const productRequests = viewerRequests;
