// Inference layer in the service worker:
//  - sends new chat comments to the on-device tagger (shared offscreen document) and keeps the tags,
//  - every few seconds asks the LLM provider for a mood summary and suggestions over the last minute.
// Keywords stay the fallback: anything untagged is scored by the keyword rules in core/insights.

import type { ChatMessage, LiveStats, Product } from '../adapters/types';
import { insightInput } from '../core/ai/insight';
import { DEFAULT_AI_SETTINGS, type AiSettings, type AiState, type ChatInsight, type LlmProvider, type TagMap, type TaggerStatus } from '../core/ai/types';
import { OFFSCREEN_JUSTIFICATION, OFFSCREEN_REASONS } from '../shared/offscreen';
import { createProvider, DEFAULT_MODEL } from './providers/selected';
import { setSummaryWriter } from '../core/reports/writer';
import type { SummaryReport } from '../core/reports/summary';

const SUMMARY_SYSTEM =
  'You write the 5-minute operator summary for a TikTok Shop LIVE. Given the report JSON, return exactly 3 short bullets in English (max 18 words each): what sold, what viewers want or struggle with, and the one thing to do next. Use product numbers like No.9. Only use facts in the report.';
const SUMMARY_SCHEMA = { type: 'object', properties: { bullets: { type: 'array', items: { type: 'string' } } }, required: ['bullets'] };

const SETTINGS_KEY = 'ai-settings-v1';
const TAGS_MAX = 4000;
const FLAVOR = typeof __FLAVOR__ === 'string' ? __FLAVOR__ : 'local';

export interface AiSource {
  messages(): ChatMessage[];
  products(): Product[];
  stats(): LiveStats | null;
  changed(): void;
}

export class AiEngine {
  settings: AiSettings = { ...DEFAULT_AI_SETTINGS, model: DEFAULT_MODEL };
  private tags: TagMap = {};
  private tagOrder: string[] = [];
  private queued = new Set<string>();
  private inFlight = false;
  private tagger: TaggerStatus = { state: 'off', tagged: 0 };
  private offPort: chrome.runtime.Port | null = null;
  private provider: LlmProvider;
  private providerStatus: AiState['llm']['status'] = null;
  private llmBusy = false;
  private llmError: string | undefined;
  private insight: ChatInsight | null = null;
  private lastLlmAt = 0;
  private lastLlmMsgId: string | null = null;
  private msHistory: number[] = [];
  private proxyUrl: string | undefined;

  constructor(private src: AiSource) {
    this.provider = createProvider({ model: () => this.settings.model, proxyUrl: () => this.proxyUrl });
    chrome.storage.local.get(SETTINGS_KEY).then((r) => {
      const s = r[SETTINGS_KEY] as (Partial<AiSettings> & { proxyUrl?: string }) | undefined;
      if (s) this.settings = { ...this.settings, ...s };
      this.proxyUrl = s?.proxyUrl;
      if (this.settings.tagger) void this.ensureOffscreen().then(() => this.postOff({ to: 'tagger', kind: 'load' }));
      if (this.settings.llm) void this.checkProvider();
    });
    setInterval(() => void this.llmTick(), 1000);
    // The 5-minute summary (core/reports) asks this writer for its bullets while Claude is on.
    setSummaryWriter({
      bullets: async (report: SummaryReport) => {
        if (!this.settings.llm) throw new Error('Claude is off');
        const { text: _t, bullets: _b, ...facts } = report;
        const r = (await this.provider.json({ system: SUMMARY_SYSTEM, prompt: JSON.stringify(facts), schema: SUMMARY_SCHEMA, timeoutMs: 19_000 })) as { bullets?: unknown };
        const b = Array.isArray(r?.bullets) ? r.bullets.map(String).filter(Boolean) : [];
        if (b.length !== 3) throw new Error('bad bullets');
        return b;
      },
    });
  }

  state(): AiState {
    return {
      flavor: FLAVOR,
      tagger: this.tagger,
      tags: this.tags,
      llm: { enabled: this.settings.llm, provider: this.provider.name, status: this.providerStatus, busy: this.llmBusy, lastError: this.llmError, intervalSec: this.settings.intervalSec, model: this.settings.model },
      insight: this.insight,
    };
  }

  /** Only tags for the messages the panel actually receives (keyed by message id). */
  stateFor(messages: ChatMessage[]): AiState {
    const tags: TagMap = {};
    for (const m of messages) if (this.tags[m.id]) tags[m.id] = this.tags[m.id]!;
    return { ...this.state(), tags };
  }

  async updateSettings(patch: Partial<AiSettings>) {
    const was = this.settings;
    this.settings = { ...this.settings, ...patch, intervalSec: Math.max(5, Math.min(120, patch.intervalSec ?? this.settings.intervalSec)) };
    await chrome.storage.local.set({ [SETTINGS_KEY]: { ...this.settings, proxyUrl: this.proxyUrl } });
    if (this.settings.tagger && !was.tagger) this.onMessages();
    if (!this.settings.tagger) this.tagger = { ...this.tagger, state: 'off' };
    if (this.settings.llm && !was.llm) void this.checkProvider();
    this.src.changed();
  }

  async checkProvider() {
    this.providerStatus = await this.provider.check();
    this.src.changed();
    return this.providerStatus;
  }

  reset() {
    this.tags = {};
    this.tagOrder = [];
    this.queued.clear();
    this.insight = null;
    this.lastLlmMsgId = null;
  }

  // ---- on-device tagger ----

  /** Call after new chat arrives. Queues untagged real comments. */
  onMessages() {
    if (!this.settings.tagger) return;
    for (const m of this.src.messages().slice(-400)) if (!m.isHost && !this.tags[m.id] && m.text.trim()) this.queued.add(m.id);
    void this.flush();
  }

  private async flush() {
    if (this.inFlight || !this.queued.size || this.tagger.state === 'error') return;
    if (!(await this.ensureOffscreen())) return;
    const byId = new Map(this.src.messages().map((m) => [m.id, m]));
    const items = [...this.queued].slice(-64).flatMap((id) => {
      const m = byId.get(id);
      return m ? [{ id, text: m.text }] : [];
    });
    this.queued.clear();
    if (!items.length) return;
    this.inFlight = true;
    this.postOff({ to: 'tagger', kind: 'tag', items });
  }

  private async ensureOffscreen(): Promise<boolean> {
    try {
      const ctx = await chrome.runtime.getContexts?.({ contextTypes: ['OFFSCREEN_DOCUMENT' as chrome.runtime.ContextType] });
      if (!ctx?.length) await chrome.offscreen.createDocument({ url: 'offscreen.html', reasons: OFFSCREEN_REASONS, justification: OFFSCREEN_JUSTIFICATION });
      return true;
    } catch (e) {
      // "Only a single offscreen document may be created" means another call won the race: fine.
      if (/single offscreen/i.test(String(e))) return true;
      this.tagger = { ...this.tagger, state: 'error', detail: String(e) };
      this.src.changed();
      return false;
    }
  }

  private outbox: Record<string, unknown>[] = [];
  private postOff(m: Record<string, unknown>) {
    if (this.offPort) this.offPort.postMessage(m);
    else this.outbox.push(m);
  }

  /** The offscreen document connects with chrome.runtime.connect({name: 'offscreen'}). */
  attachOffscreen(port: chrome.runtime.Port) {
    this.offPort = port;
    port.onDisconnect.addListener(() => {
      if (this.offPort === port) this.offPort = null;
      this.inFlight = false;
    });
    port.onMessage.addListener((m: Record<string, unknown>) => {
      if (m.from !== 'tagger') return;
      if (m.kind === 'status') {
        this.tagger = { ...this.tagger, state: m.state as TaggerStatus['state'], progress: m.progress as number | undefined, model: m.model as string | undefined, detail: m.detail as string | undefined };
        if (m.state === 'error') this.inFlight = false;
      } else if (m.kind === 'tags') {
        const tags = m.tags as TagMap;
        for (const [id, t] of Object.entries(tags)) {
          if (!this.tags[id]) this.tagOrder.push(id);
          this.tags[id] = t;
        }
        while (this.tagOrder.length > TAGS_MAX) delete this.tags[this.tagOrder.shift()!];
        const n = Number(m.n) || 1;
        this.msHistory = [...this.msHistory, Number(m.ms) / n].slice(-20);
        this.tagger = { ...this.tagger, state: 'ready', tagged: this.tagger.tagged + Object.keys(tags).length, msPerComment: Math.round((this.msHistory.reduce((a, b) => a + b, 0) / this.msHistory.length) * 10) / 10 };
        this.inFlight = false;
        void this.flush();
      } else if (m.kind === 'error') {
        this.inFlight = false;
        this.tagger = { ...this.tagger, detail: String(m.detail) };
      }
      this.src.changed();
    });
    while (this.outbox.length) port.postMessage(this.outbox.shift());
  }

  // ---- LLM layer ----

  private async llmTick() {
    if (!this.settings.llm || this.llmBusy) return;
    const now = Date.now();
    if (now - this.lastLlmAt < this.settings.intervalSec * 1000) return;
    const msgs = this.src.messages();
    const last = msgs.filter((m) => !m.isHost).at(-1);
    // Only spend a call when there is new chat since the last one.
    if (!last || last.id === this.lastLlmMsgId || now - last.createdAt > 60_000) return;
    this.lastLlmAt = now;
    this.lastLlmMsgId = last.id;
    this.llmBusy = true;
    this.src.changed();
    try {
      const input = insightInput(msgs, this.src.products(), this.src.stats(), this.tags, now, this.insight?.summary);
      if (!input.comments.length) return;
      this.insight = await this.provider.analyze(input);
      this.llmError = undefined;
      if (!this.providerStatus?.ok) this.providerStatus = { ok: true, detail: this.provider.name };
    } catch (e) {
      this.llmError = (e as Error).message;
    } finally {
      this.llmBusy = false;
      this.src.changed();
    }
  }
}
