// Shared offscreen document host. Chrome allows one offscreen document per extension, so every
// module that needs a DOM page (on-device chat tagger, captions/Whisper, ...) registers a handler here.
//
// Worker -> offscreen: { to: '<handler>', ...payload }   (over the 'offscreen' port)
// Offscreen -> worker: { from: '<handler>', ...payload }
//
// Handlers are long-lived (they can hold a model, a MediaStream or an AudioContext for the whole LIVE).
// Add a handler: create src/offscreen/<name>.ts that calls registerHandler(), import it in main.ts, and
// add any extra creation reason (e.g. 'USER_MEDIA') to OFFSCREEN_REASONS in src/shared/offscreen.ts.

export interface OffscreenHandler {
  name: string;
  /** Called for every message addressed to this handler. `send` posts an event back to the worker. */
  onMessage(msg: Record<string, unknown>, send: (event: Record<string, unknown>) => void): void | Promise<void>;
}

const handlers = new Map<string, OffscreenHandler>();
let port: chrome.runtime.Port | null = null;
const outbox: Record<string, unknown>[] = [];

function post(m: Record<string, unknown>) {
  if (!port) return void outbox.push(m);
  try {
    port.postMessage(m);
  } catch {
    outbox.push(m);
  }
}

export function registerHandler(h: OffscreenHandler) {
  handlers.set(h.name, h);
}

export function startHost() {
  const connect = () => {
    port = chrome.runtime.connect({ name: 'offscreen' });
    port.onMessage.addListener((msg: Record<string, unknown>) => {
      const h = handlers.get(String(msg.to));
      if (!h) return post({ from: 'host', kind: 'error', detail: `no handler ${String(msg.to)}` });
      Promise.resolve(h.onMessage(msg, (e) => post({ ...e, from: h.name }))).catch((err) => post({ from: h.name, kind: 'error', detail: String(err?.message ?? err) }));
    });
    // The worker can be suspended and restarted; reconnect so messages keep flowing.
    port.onDisconnect.addListener(() => {
      port = null;
      setTimeout(connect, 500);
    });
    while (outbox.length) post(outbox.shift()!);
    post({ from: 'host', kind: 'hello', handlers: [...handlers.keys()] });
  };
  connect();
}
