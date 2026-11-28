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

export function parseProduct(raw: RawProduct): Product {
  const text = raw.text;
  const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const indexLine = lines.find((l) => /^(No\.\s*)?\d{1,3}$/.test(l));
  const index = indexLine ? Number(indexLine.replace(/\D/g, '')) : undefined;
  // Title: first line with letters that isn't a known label or button.
  const label = /^(No\.|In stock|Low stock|Unpin|Pin|Clicks?|Added to cart|Items? sold|Sold|Flash sale|Ends in|Round|\$|USD)/i;
  const title = lines.find((l) => /\p{L}{3,}/u.test(l) && !label.test(l) && l.length > 3) ?? lines[0] ?? '';

  const low = /Low stock\s*:?\s*([\d,]+)/i.exec(text);
  const inStock = /In stock\s*:?\s*([\d,]+)/i.exec(text);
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
    clicks: num(text, /Clicks?\s*:?\s*\n?\s*([\d.,]+[kKmM]?)/i),
    addedToCart: num(text, /Added to cart\s*:?\s*\n?\s*([\d.,]+[kKmM]?)/i),
    sold: num(text, /(?:Items? )?sold\s*:?\s*\n?\s*([\d.,]+[kKmM]?)/i),
  };
}
