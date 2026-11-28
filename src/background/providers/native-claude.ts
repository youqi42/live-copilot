// Local build: Claude through the person's own Claude Code CLI, via the native messaging host
// (native-host/host.mjs, installed with native-host/install.sh). Free on their Claude plan; no key here.

import { insightPrompt, INSIGHT_SCHEMA, parseInsight } from '../../core/ai/insight';
import type { ChatInsight, InsightInput, LlmProvider, ProviderStatus } from '../../core/ai/types';

export const NATIVE_HOST = 'com.livecopilot.claude';

type Pending = { resolve: (v: Record<string, unknown>) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> };

export class NativeClaudeProvider implements LlmProvider {
  readonly id = 'claude-code';
  readonly name = 'Claude Code (this Mac)';
  private port: chrome.runtime.Port | null = null;
  private pending = new Map<string, Pending>();
  private seq = 0;
  constructor(private model: () => string) {}

  private connect() {
    if (this.port) return this.port;
    const port = chrome.runtime.connectNative(NATIVE_HOST);
    port.onMessage.addListener((m: Record<string, unknown>) => {
      const p = this.pending.get(String(m.id));
      if (!p) return;
      this.pending.delete(String(m.id));
      clearTimeout(p.timer);
      if (m.ok === false) p.reject(new Error(String(m.error ?? 'helper error')));
      else p.resolve(m);
    });
    port.onDisconnect.addListener(() => {
      const err = chrome.runtime.lastError?.message ?? 'helper disconnected';
      this.port = null;
      for (const [id, p] of this.pending) {
        clearTimeout(p.timer);
        p.reject(new Error(/not found|forbidden/i.test(err) ? 'Helper not installed. Run native-host/install.sh on this Mac.' : err));
        this.pending.delete(id);
      }
    });
    return (this.port = port);
  }

  private call(msg: Record<string, unknown>, timeoutMs: number): Promise<Record<string, unknown>> {
    const id = String(++this.seq);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`helper timed out after ${Math.round(timeoutMs / 1000)}s`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try {
        this.connect().postMessage({ ...msg, id });
      } catch (e) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(e instanceof Error ? e : new Error(String(e)));
      }
    });
  }

  async check(): Promise<ProviderStatus> {
    try {
      const r = await this.call({ kind: 'ping' }, 15_000);
      return r.claude ? { ok: true, detail: `Helper ${r.version} · Claude Code ${r.claude}` } : { ok: false, detail: String(r.error ?? 'Claude Code CLI not found on this Mac') };
    } catch (e) {
      return { ok: false, detail: (e as Error).message };
    }
  }

  async json(task: { system: string; prompt: string; schema: object; timeoutMs: number }): Promise<unknown> {
    const r = await this.call({ kind: 'json', system: task.system, prompt: task.prompt, schema: task.schema, model: this.model() }, task.timeoutMs);
    return typeof r.result === 'string' ? JSON.parse(r.result.slice(r.result.indexOf('{'), r.result.lastIndexOf('}') + 1)) : r.result;
  }

  async analyze(input: InsightInput): Promise<ChatInsight> {
    const t0 = Date.now();
    const r = await this.call({ kind: 'analyze', prompt: insightPrompt(input), schema: INSIGHT_SCHEMA, model: this.model() }, 90_000);
    return parseInsight(r.result, { provider: this.id, latencyMs: Date.now() - t0, input });
  }
}
