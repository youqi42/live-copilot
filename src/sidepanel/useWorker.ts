import { useEffect, useRef, useState } from 'react';
import type { PanelState, PanelToWorker, WorkerToPanel } from '../shared/protocol';

/** Connects to the service worker and keeps the latest state. Reconnects if the worker restarts. */
export function useWorker() {
  const [state, setState] = useState<PanelState | null>(null);
  const portRef = useRef<chrome.runtime.Port | null>(null);
  const exportCb = useRef<((json: string) => void) | null>(null);

  useEffect(() => {
    let closed = false;
    const connect = () => {
      if (closed) return;
      const port = chrome.runtime.connect({ name: 'panel' });
      portRef.current = port;
      port.onMessage.addListener((msg: WorkerToPanel) => {
        if (msg.kind === 'state') setState(msg.state);
        else if (msg.kind === 'export') exportCb.current?.(msg.json);
      });
      port.onDisconnect.addListener(() => {
        portRef.current = null;
        setTimeout(connect, 500);
      });
      port.postMessage({ kind: 'get-state' } satisfies PanelToWorker);
    };
    connect();
    return () => {
      closed = true;
      portRef.current?.disconnect();
    };
  }, []);

  const send = (m: PanelToWorker) => portRef.current?.postMessage(m);
  const exportSession = () =>
    new Promise<string>((resolve) => {
      exportCb.current = resolve;
      send({ kind: 'export-session' });
    });
  return { state, send, exportSession };
}
