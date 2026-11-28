// Worker-side: analytics panel text -> LiveStats. Label-anchored, not positional.

import type { LiveStats } from '../types';
import { TIKTOK } from './selectors';

/** "$1,234.56" -> 1234.56, "12.3K" -> 12300, "4.5%" -> 0.045 (when pct). */
export function parseNumber(s: string, pct = false): number | undefined {
  const m = /(-?[\d.,]+)\s*([kKmM万]?)\s*(%?)/.exec(s.replace(/\s/g, ' '));
  if (!m) return undefined;
  let n = Number(m[1]!.replace(/,/g, ''));
  if (!Number.isFinite(n)) return undefined;
  const unit = m[2]!.toLowerCase();
  if (unit === 'k') n *= 1e3;
  else if (unit === 'm') n *= 1e6;
  else if (unit === '万') n *= 1e4;
  if (pct || m[3] === '%') n /= 100;
  return n;
}

/** "1h 2m 3s", "02:15", "45s", "1m 5s" -> seconds */
export function parseDuration(s: string): number | undefined {
  const t = s.trim();
  const clock = /^(\d+):(\d{2})(?::(\d{2}))?$/.exec(t);
  if (clock) {
    const [a, b, c] = [Number(clock[1]), Number(clock[2]), clock[3] != null ? Number(clock[3]) : null];
    return c == null ? a * 60 + b : a * 3600 + b * 60 + c;
  }
  let total = 0;
  let any = false;
  for (const m of t.matchAll(/(\d+(?:\.\d+)?)\s*(h|hr|m|min|s|sec)\b/gi)) {
    any = true;
    const v = Number(m[1]);
    const u = m[2]!.toLowerCase();
    total += u.startsWith('h') ? v * 3600 : u.startsWith('m') ? v * 60 : v;
  }
  return any ? total : undefined;
}

const hasDigit = (s: string) => /\d/.test(s);

/** Find label, return the first value after it (same line after the label, or one of the next 2 lines). */
function valueAfter(lines: string[], labels: readonly string[]): string | undefined {
  for (const label of labels) {
    const i = lines.findIndex((l) => l === label || l.startsWith(label + ' ') || l.startsWith(label + ':'));
    if (i < 0) continue;
    const rest = lines[i]!.slice(label.length).replace(/^[:\s]+/, '');
    if (rest && hasDigit(rest)) return rest;
    for (const next of lines.slice(i + 1, i + 3)) if (hasDigit(next)) return next;
  }
  return undefined;
}

export function parseStats(text: string, suggestion: string | null, at = Date.now()): LiveStats {
  const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const L = TIKTOK.statsLabels;
  const v = (labels: readonly string[]) => valueAfter(lines, labels);
  const out: LiveStats = { at };
  const gmv = v(L.gmv);
  if (gmv) out.gmv = parseNumber(gmv);
  const sold = v(L.itemsSold);
  if (sold) out.itemsSold = parseNumber(sold);
  const viewers = v(L.viewers);
  if (viewers) out.viewers = parseNumber(viewers);
  const avg = v(L.avgViewSec);
  if (avg) out.avgViewSec = parseDuration(avg);
  const clicks = v(L.productClicks);
  if (clicks) out.productClicks = parseNumber(clicks);
  const ttr = v(L.tapThroughRate);
  if (ttr) out.tapThroughRate = parseNumber(ttr, true);
  const sug = suggestion ?? lines.find((l) => l.startsWith(TIKTOK.suggestionLabel)) ?? null;
  if (sug) {
    const cleaned = sug.replace(new RegExp('^' + TIKTOK.suggestionLabel + '\\s*:?\\s*'), '').trim();
    if (cleaned) out.platformSuggestion = cleaned;
  }
  return out;
}
