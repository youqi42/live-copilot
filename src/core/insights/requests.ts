// Product requests: viewers using TikTok's "Ask to show" on a product (engagement feed, requests_filter).
// Grouped per product number; each group stays up for REQUEST_TTL_MS after its latest request.

import type { ActivityEvent } from '../../adapters/types';
import type { ItemId } from '../shared';

export const REQUEST_TTL_MS = 2 * 60_000;
/** Show the countdown only in the last 15 seconds. */
export const REQUEST_COUNTDOWN_MS = 15_000;

export interface ProductRequest {
  /** 'req:<productNo>' */
  id: ItemId;
  productNo: number;
  title?: string;
  /** Total asks in the group (sum of requestDemoCount). */
  asks: number;
  names: string[];
  firstAt: number;
  lastAt: number;
  expiresAt: number;
}

/** Open product requests, most asked first. A Done record hides requests made before it. */
export function productRequests(activity: ActivityEvent[], now = Date.now(), done: Record<ItemId, { at: number }> = {}, ttlMs = REQUEST_TTL_MS): ProductRequest[] {
  const map = new Map<number, ProductRequest>();
  for (const e of activity) {
    if (e.kind !== 'request' || e.productNo == null) continue;
    const id = 'req:' + e.productNo;
    if (e.createdAt <= (done[id]?.at ?? 0)) continue;
    let r = map.get(e.productNo);
    if (!r) map.set(e.productNo, (r = { id, productNo: e.productNo, title: e.productTitle, asks: 0, names: [], firstAt: e.createdAt, lastAt: 0, expiresAt: 0 }));
    r.asks += e.count ?? 1;
    if (e.nickname && !r.names.includes(e.nickname)) r.names.push(e.nickname);
    r.firstAt = Math.min(r.firstAt, e.createdAt);
    r.lastAt = Math.max(r.lastAt, e.createdAt);
    if (!r.title && e.productTitle) r.title = e.productTitle;
  }
  const out: ProductRequest[] = [];
  for (const r of map.values()) {
    r.expiresAt = r.lastAt + ttlMs;
    if (r.expiresAt > now) out.push(r);
  }
  return out.sort((a, b) => b.asks - a.asks || b.lastAt - a.lastAt);
}
