// ISOLATED-world bridge. MAIN-world code can't use chrome.runtime, so this relays its messages.
// It only accepts well-formed envelopes from this window, so page code can't forge other commands.

import { isPageEnvelope } from '../shared/protocol';

let port: chrome.runtime.Port | null = null;
const backlog: unknown[] = [];

function connect() {
  try {
    port = chrome.runtime.connect({ name: 'page' });
    port.onDisconnect.addListener(() => {
      port = null;
      // The service worker restarted or the extension reloaded. Retry shortly.
      setTimeout(connect, 1000);
    });
    while (backlog.length && port) port.postMessage(backlog.shift());
  } catch {
    // Extension context invalidated (extension was reloaded). This tab needs a refresh; stop quietly.
    port = null;
  }
}

window.addEventListener('message', (ev) => {
  if (ev.source !== window || ev.origin !== location.origin) return;
  if (!isPageEnvelope(ev.data)) return;
  const msg = ev.data.msg;
  if (port) {
    try {
      port.postMessage(msg);
      return;
    } catch {
      port = null;
    }
  }
  backlog.push(msg);
  if (backlog.length > 20) backlog.shift();
});

connect();
