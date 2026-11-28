// MAIN world, document_start. Wraps fetch and XHR to OBSERVE the page's own streamer_desktop calls.
// Read-only: it never sends, changes or blocks a request. It records:
//  - runtime context for mutes (room_id, app_id, ec_streamer_key)
//  - the common query params the page uses
//  - which endpoints exist (to find unmute and muted/blocked list APIs in step 4)

import { TIKTOK } from '../adapters/tiktok/selectors';
import type { CapturedContext } from '../shared/protocol';

const COMMON_QUERY_KEYS = ['user_language', 'locale', 'aid', 'app_name', 'device_platform', 'page_scene', 'carrier_region'];

export function installNetHook(onChange: (ctx: CapturedContext) => void): () => boolean {
  const ctx: CapturedContext = { endpoints: [] };
  let installed = false;

  const note = (method: string, rawUrl: string, body: unknown) => {
    try {
      const url = new URL(rawUrl, location.href);
      if (!url.pathname.includes(TIKTOK.api.pathMarker)) return;
      let changed = false;

      const common: Record<string, string> = { ...(ctx.commonQuery ?? {}) };
      for (const k of COMMON_QUERY_KEYS) {
        const v = url.searchParams.get(k);
        if (v != null && common[k] !== v) {
          common[k] = v;
          changed = true;
        }
      }
      ctx.commonQuery = common;
      const qRoom = url.searchParams.get('room_id');
      if (qRoom && qRoom !== ctx.roomId) {
        ctx.roomId = qRoom;
        changed = true;
      }

      let parsed: Record<string, unknown> | null = null;
      if (typeof body === 'string' && body.startsWith('{')) {
        try {
          parsed = JSON.parse(body) as Record<string, unknown>;
        } catch {
          /* not JSON */
        }
      }
      if (parsed) {
        const meta = (parsed.meta ?? parsed) as Record<string, unknown>;
        const room = meta.room_id ?? parsed.room_id;
        if (room != null && String(room) !== ctx.roomId) {
          ctx.roomId = String(room);
          changed = true;
        }
        if (meta.app_id != null && meta.app_id !== ctx.appId) {
          ctx.appId = meta.app_id as number | string;
          changed = true;
        }
        if (typeof meta.ec_streamer_key === 'string' && meta.ec_streamer_key !== ctx.ecStreamerKey) {
          ctx.ecStreamerKey = meta.ec_streamer_key;
          changed = true;
        }
      }

      const bodyKeys = parsed ? Object.keys(parsed).sort() : [];
      const ep = ctx.endpoints.find((e) => e.method === method && e.path === url.pathname);
      if (ep) {
        ep.count++;
        ep.lastAt = Date.now();
      } else if (ctx.endpoints.length < 150) {
        ctx.endpoints.push({ method, path: url.pathname, bodyKeys, count: 1, lastAt: Date.now() });
        changed = true;
      }
      if (changed) onChange(structuredClone(ctx));
    } catch {
      /* never break the page */
    }
  };

  try {
    const origFetch = window.fetch;
    window.fetch = function (this: unknown, input: RequestInfo | URL, init?: RequestInit) {
      try {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
        note(method, url, init?.body);
      } catch {
        /* ignore */
      }
      return origFetch.apply(this, [input, init] as Parameters<typeof fetch>);
    } as typeof fetch;

    const XHR = XMLHttpRequest.prototype;
    const origOpen = XHR.open;
    const origSend = XHR.send;
    const meta = new WeakMap<XMLHttpRequest, { method: string; url: string }>();
    XHR.open = function (this: XMLHttpRequest, method: string, url: string | URL, ...rest: unknown[]) {
      meta.set(this, { method: String(method).toUpperCase(), url: String(url) });
      return (origOpen as (...a: unknown[]) => void).call(this, method, url, ...rest);
    } as typeof XHR.open;
    XHR.send = function (this: XMLHttpRequest, body?: Document | XMLHttpRequestBodyInit | null) {
      const m = meta.get(this);
      if (m) note(m.method, m.url, body);
      return origSend.call(this, body);
    };
    installed = true;
  } catch {
    installed = false;
  }
  return () => installed;
}
