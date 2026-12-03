// Commercial build: Anthropic API through a key-holding proxy. The extension never holds an API key.
// The proxy is not built yet (it is a paid backend and needs Youqi's approval). Until a proxy URL is
// set, check() reports "not configured" and the dashboard runs on the on-device tagger + keywords.

import Anthropic from '@anthropic-ai/sdk';
import RUBRIC from '../../../native-host/skill/live-insights/SKILL.md?raw';
import { insightPrompt, INSIGHT_SCHEMA, parseInsight } from '../../core/ai/insight';
import type { ChatInsight, InsightInput, LlmProvider, ProviderStatus } from '../../core/ai/types';

/** The rubric without its YAML front matter. Same text the local skill uses. */
export const SYSTEM = RUBRIC.replace(/^---[\s\S]*?---\s*/, '');

/** JSON schema with additionalProperties: false on every object, as structured outputs requires. */
function strict(s: unknown): unknown {
  if (Array.isArray(s)) return s.map(strict);
  if (!s || typeof s !== 'object') return s;
  const o: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(s)) o[k] = strict(v);
  if (o.type === 'object') o.additionalProperties = false;
  return o;
}

export class AnthropicProxyProvider implements LlmProvider {
  readonly id = 'anthropic-api';
  readonly name = 'Claude (Anthropic API)';
  constructor(private proxyUrl: () => string | undefined, private model: () => string) {}

  private client() {
    const baseURL = this.proxyUrl();
    if (!baseURL) throw new Error('No proxy configured');
    // The proxy adds the real key and checks the user's licence; this placeholder never leaves as a secret.
    return new Anthropic({ baseURL, apiKey: 'via-proxy', dangerouslyAllowBrowser: true, maxRetries: 1, timeout: 30_000 });
  }

  async check(): Promise<ProviderStatus> {
    return this.proxyUrl() ? { ok: true, detail: `Proxy ${this.proxyUrl()}` } : { ok: false, detail: 'Not configured: the API proxy is not set up yet' };
  }

  async json(task: { system: string; prompt: string; schema: object; timeoutMs: number }): Promise<unknown> {
    const res = await this.client().beta.messages.create(
      {
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        model: this.model(),
        max_tokens: 1024,
        system: task.system,
        output_config: { effort: 'low', format: { type: 'json_schema', schema: strict(task.schema) as Record<string, unknown> } },
        messages: [{ role: 'user', content: task.prompt }],
      },
      { timeout: task.timeoutMs },
    );
    if (res.stop_reason === 'refusal') throw new Error('model declined');
    return JSON.parse(res.content.map((b) => (b.type === 'text' ? b.text : '')).join(''));
  }

  async analyze(input: InsightInput): Promise<ChatInsight> {
    const t0 = Date.now();
    // Server-side fallback: if the model declines a window, the API retries it on a fallback model in the same call.
    const res = await this.client().beta.messages.create({
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      model: this.model(),
      max_tokens: 2048,
      system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
      output_config: { effort: 'low', format: { type: 'json_schema', schema: strict(INSIGHT_SCHEMA) as Record<string, unknown> } },
      messages: [{ role: 'user', content: insightPrompt(input) }],
    });
    if (res.stop_reason === 'refusal') throw new Error('model declined this window');
    const text = res.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
    return parseInsight(text, { provider: this.id, latencyMs: Date.now() - t0, input });
  }
}
