// Turns page-side health into named checks the panel can show. Adds staleness checks.

import type { AdapterHealth, HealthCheck } from '../types';
import type { CapturedContext, PageHealth } from '../../shared/protocol';

export const STALE_MS = 5000;

export function buildHealth(
  page: PageHealth | null,
  lastTickAt: number | null,
  ctx: CapturedContext | null,
  now = Date.now(),
): AdapterHealth {
  const checks: HealthCheck[] = [];
  if (!page || lastTickAt == null) {
    checks.push({ name: 'page-connection', ok: false, detail: 'no LIVE Manager tab connected (open or refresh LIVE Manager)', at: now });
    return { checks };
  }
  const stale = now - lastTickAt > STALE_MS;
  checks.push({
    name: 'page-connection',
    ok: !stale,
    detail: stale ? `no data from the page for ${Math.round((now - lastTickAt) / 1000)}s (tab closed, asleep or refreshing)` : 'receiving data',
    at: lastTickAt,
  });
  checks.push({ name: 'chat-reader', ...page.chatReader, at: lastTickAt });
  checks.push({ name: 'purchases-reader', ...page.activityReader, at: lastTickAt });
  if (page.engagementReader) checks.push({ name: 'cart-views-reader', ...page.engagementReader, at: lastTickAt });
  checks.push({ name: 'stats-reader', ...page.statsReader, at: lastTickAt });
  checks.push({ name: 'products-reader', ...page.productsReader, at: lastTickAt });
  checks.push({ name: 'net-hook', ...page.netHook, at: lastTickAt });
  const haveCtx = !!(ctx?.roomId && ctx.appId != null && ctx.ecStreamerKey);
  checks.push({
    name: 'mute-context',
    ok: haveCtx,
    detail: haveCtx
      ? 'room_id, app_id and ec_streamer_key captured'
      : `missing ${[!ctx?.roomId && 'room_id', ctx?.appId == null && 'app_id', !ctx?.ecStreamerKey && 'ec_streamer_key'].filter(Boolean).join(', ')}: mute one user in the TikTok UI to capture (needed from step 4)`,
    at: now,
  });
  return { checks };
}
