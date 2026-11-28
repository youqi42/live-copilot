// Worker-side: product card text -> Product. Pure, unit-tested.

import type { Product } from '../types';
import type { RawProduct } from '../../shared/protocol';
import { parseNumber } from './parse-stats';

function num(text: string, re: RegExp): number | undefined {
  const m = re.exec(text);
  return m ? parseNumber(m[1]!) : undefined;
}

function parseMmSs(s: string): number | undefined {
  const m = /(\d+):(\d{2})(?::(\d{2}))?/.exec(s);
  if (!m) return undefined;
  return m[3] != null ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : Number(m[1]) * 60 + Number(m[2]);
}

/** Live stats from a card's text: "Clicks\n3.7K\n|\nAdded to cart\n237\n|\nAttr. items sold\n198". "--" means none yet. */
export function cardStats(text: string): Pick<Product, 'clicks' | 'addedToCart' | 'sold'> {
  const after = (label: RegExp) => {
    const m = label.exec(text);
    if (!m) return undefined;
    const v = /^\s*:?\s*\n?\s*([\d.,]+[kKmM]?|--)/.exec(text.slice(m.index + m[0].length));
    if (!v || v[1] === '--') return undefined;
    return parseNumber(v[1]!);
  };
  return { clicks: after(/Clicks?/i), addedToCart: after(/Added to cart/i), sold: after(/(?:Attr\. )?(?:items? )?sold/i) };
}

/**
 * Product from React state when available (preferred), else from card text.
 * `noByTitle` maps titles to the "No." shown to viewers, learned from purchase and cart events.
 */
export function parseProduct(raw: RawProduct, noByTitle?: Map<string, number>, now = Date.now()): Product {
  if (raw.data) {
    const d = raw.data;
    let flashSale: Product['flashSale'];
    if (d.flashSale && (d.flashSale.endTime || d.flashSale.status != null)) {
      const end = d.flashSale.endTime;
      const begin = d.flashSale.beginTime;
      const status: 'running' | 'ready' | 'ended' = end && now >= end ? 'ended' : begin && now < begin ? 'ready' : 'running';
      flashSale = { status, endsAt: end, endsInSec: end && status === 'running' ? Math.max(0, Math.round((end - now) / 1000)) : undefined, price: d.flashSale.price };
      const q = /Quantity:\s*(\d+)\s*\/\s*(\d+)/i.exec(raw.text);
      if (q) {
        flashSale.quantityLeft = Number(q[1]);
        flashSale.quantityTotal = Number(q[2]);
      }
    }
    const stock = flashSale?.quantityLeft ?? d.stock;
    return {
      id: d.productId,
      index: noByTitle?.get(d.title),
      title: d.title,
      price: flashSale?.price ?? d.price,
      originalPrice: d.originalPrice,
      pinned: !!d.pinned || raw.hasUnpin,
      stock,
      lowStock: /Low stock/i.test(raw.text) || (stock != null && stock <= 20),
      flashSale,
      ...cardStats(raw.text),
    };
  }
  const text = raw.text;
  const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const indexLine = lines.find((l) => /^(No\.\s*)?\d{1,3}$/.test(l));
  const index = indexLine ? Number(indexLine.replace(/\D/g, '')) : undefined;
  // Title: first line with letters that isn't a known label or button.
  const label = /^(No\.|In stock|Low stock|Unpin|Pin|Clicks?|Added to cart|Items? sold|Sold|Flash sale|Ends in|Round|\$|USD)/i;
  const title = lines.find((l) => /\p{L}{3,}/u.test(l) && !label.test(l) && l.length > 3) ?? lines[0] ?? '';

  const low = /Low stock\s*:?\s*([\d.,]+[kKmM]?)/i.exec(text);
  const inStock = /In stock\s*:?\s*([\d.,]+[kKmM]?)/i.exec(text);
  const stock = low ? parseNumber(low[1]!) : inStock ? parseNumber(inStock[1]!) : undefined;

  let flashSale: Product['flashSale'];
  const round = num(text, /Round\s*(\d+)/i);
  if (/Ends in/i.test(text)) {
    const after = text.slice(text.search(/Ends in/i));
    flashSale = { status: 'running', endsInSec: parseMmSs(after), round };
  } else if (/ready to start/i.test(text)) flashSale = { status: 'ready', round };
  else if (/has ended/i.test(text)) flashSale = { status: 'ended', round };

  return {
    id: `${index ?? ''}:${title.slice(0, 60)}`,
    index,
    title,
    pinned: raw.hasUnpin,
    stock,
    lowStock: !!low,
    flashSale,
    ...cardStats(text),
  };
}
