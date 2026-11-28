// Suggestions driven by chat mood (replaces question-based "Say next").
// Each suggestion stays up SUGGESTION_TTL_MS after the latest comment that triggered it.

import type { ItemId } from '../shared';
import type { Mood, MoodDriver, MoodReading } from './sentiment';
import type { RequestType } from './requests';
import type { Labeler } from '../products/label';

export const SUGGESTION_TTL_MS = 15_000;

export interface Suggestion {
  id: ItemId;
  mood: Mood | 'sales';
  title: string;
  /** Why: the mood numbers and an example comment. */
  meta: string;
  example?: string;
  productNo?: number;
  shownAt: number;
  expiresAt: number;
}

const TOPIC: Partial<Record<RequestType, string>> = {
  checkout: 'checkout or the coupon',
  price: 'the price or deal',
  shipping: 'shipping',
  restock: 'items selling out',
  howto: 'how to use it',
  giveaway: 'the giveaway',
};

const pct = (x: number) => `${Math.round(x * 100)}%`;
const about = (d: MoodDriver, L: (no: number) => string) => [d.productNo != null ? L(d.productNo) : '', d.topic && TOPIC[d.topic] ? TOPIC[d.topic] : ''].filter(Boolean).join(', ');

export interface SuggestionContext {
  now: number;
  done: Record<ItemId, { at: number }>;
  pinnedNo?: number;
  /** Viewers with the pinned product in their cart, and when the latest one commented. */
  cartHolders?: { count: number; lastAt: number; flashEndsInSec?: number };
  /** "#37, Name" labels; defaults to "#37". */
  label?: Labeler | ((no: number) => string);
}

export function moodSuggestions(r: MoodReading, ctx: SuggestionContext): Suggestion[] {
  const out: Suggestion[] = [];
  const L = (no: number) => (ctx.label ? ctx.label(no) : `#${no}`);
  const add = (mood: Suggestion['mood'], d: Pick<MoodDriver, 'lastAt' | 'example' | 'productNo' | 'topic'>, title: string, meta: string) => {
    const id = `mood:${mood}:${d.topic ?? ''}:${d.productNo ?? ''}`;
    if (ctx.now - d.lastAt >= SUGGESTION_TTL_MS || d.lastAt <= (ctx.done[id]?.at ?? 0)) return;
    out.push({ id, mood, title, meta, example: d.example || undefined, productNo: d.productNo, shownAt: d.lastAt, expiresAt: d.lastAt + SUGGESTION_TTL_MS });
  };
  const c = r.counts;
  const dr = r.drivers;

  if (dr.hostile && (c.hostile >= 3 || (c.hostile >= 2 && r.share.hostile >= 0.15)))
    add('hostile', dr.hostile, 'Hostile comments rising. Don\'t argue on air, keep selling', `${c.hostile} hostile in 3 min`);

  if (dr.frustrated && c.frustrated >= 2) {
    const d = dr.frustrated;
    const title =
      d.topic === 'checkout' || d.topic === 'price'
        ? 'Viewers can\'t get the deal to work. Explain step by step how to apply the coupon and check out'
        : d.topic === 'shipping'
          ? 'Viewers are worried about shipping. Say when orders ship and arrive'
          : d.topic === 'restock'
            ? `Viewers are upset ${d.productNo != null ? L(d.productNo) : 'items'} sold out. Say when it's back, or offer the closest product`
            : 'Some frustration in chat. Acknowledge it and answer it on air';
    add('frustrated', d, title, `${c.frustrated} frustrated (${pct(r.share.frustrated)})${about(d, L) ? ' · about ' + about(d, L) : ''}`);
  }

  if (dr.confused && c.confused >= 2) {
    const d = dr.confused;
    const title =
      d.topic === 'howto' || (d.productNo != null && !d.topic)
        ? `Viewers are confused about ${d.productNo != null ? L(d.productNo) : 'how to use it'}. Demo it on camera`
        : d.topic === 'price'
          ? 'Viewers are unsure about the price. Restate the price, the discount and how long it lasts'
          : 'Chat is confused. Pause and explain the current product simply';
    add('confused', d, title, `${c.confused} confused (${pct(r.share.confused)})${about(d, L) ? ' · about ' + about(d, L) : ''}`);
  }

  if (dr.excited && (c.excited >= 3 || (c.excited >= 2 && r.share.excited >= 0.4))) {
    const d = dr.excited;
    const no = d.productNo ?? ctx.pinnedNo;
    add('excited', d, `Excitement is peaking${no != null ? ` on ${L(no)}` : ''}. Push urgency now: time left, stock left, "add to cart"`, `${c.excited} excited (${pct(r.share.excited)})`);
  }

  const h = ctx.cartHolders;
  if (h && h.count >= 2 && ctx.pinnedNo != null)
    add('sales', { lastAt: h.lastAt, example: '', productNo: ctx.pinnedNo, topic: undefined }, `${h.count} viewers have ${L(ctx.pinnedNo)} in their cart. Remind them to check out`, h.flashEndsInSec != null ? `Flash sale ends in ${Math.floor(h.flashEndsInSec / 60)}:${String(h.flashEndsInSec % 60).padStart(2, '0')}` : 'Cart holders from chat badges');

  if (r.prevScore != null && r.prevScore - r.score >= 0.35 && r.total >= 5) {
    const d = Object.values(dr).sort((a, b) => b.lastAt - a.lastAt)[0];
    if (d) add('neutral', { ...d, topic: undefined, productNo: undefined }, 'Mood is dropping. Change it up: a giveaway, a flash deal or a new product', `Mood ${r.prevScore.toFixed(1)} → ${r.score.toFixed(1)}`);
  }

  if (dr.positive && c.positive >= 3 && r.share.positive >= 0.4 && out.length < 2)
    add('positive', dr.positive, 'Good vibe. Read a happy comment on air and ask viewers to follow and share', `${c.positive} positive (${pct(r.share.positive)})`);

  const order: Suggestion['mood'][] = ['hostile', 'frustrated', 'sales', 'excited', 'confused', 'neutral', 'positive'];
  return out.sort((a, b) => order.indexOf(a.mood) - order.indexOf(b.mood)).slice(0, 3);
}
