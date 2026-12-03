// Prompt builder and parser for the LLM layer. Shared by every provider so the local build
// (Claude Code + the live-insights skill) and the commercial build (Anthropic API) read chat the same way.

import type { ChatMessage, LiveStats, Product } from '../../adapters/types';
import { commentKey } from '../insights/comments';
import type { ChatInsight, InsightInput, InsightSuggestion, TagMap } from './types';
import { MOODS } from '../insights/sentiment';

export const INSIGHT_WINDOW_SEC = 60;

/** JSON schema for structured output (claude --json-schema, or a tool schema on the API). */
export const INSIGHT_SCHEMA = {
  type: 'object',
  properties: {
    moodWord: { type: 'string', enum: ['Hyped', 'Upbeat', 'Mixed', 'Confused', 'Tense', 'Hostile', 'Quiet'] },
    moodScore: { type: 'number' },
    summary: { type: 'string' },
    suggestions: {
      type: 'array',
      items: {
        type: 'object',
        properties: { title: { type: 'string' }, why: { type: 'string' }, mood: { type: 'string', enum: [...MOODS, 'sales'] }, productNo: { type: 'integer' }, quote: { type: 'string' } },
        required: ['title', 'why', 'mood'],
      },
    },
    hotProducts: { type: 'array', items: { type: 'object', properties: { productNo: { type: 'integer' }, why: { type: 'string' } }, required: ['productNo', 'why'] } },
    answerIds: { type: 'array', items: { type: 'string' } },
  },
  required: ['moodWord', 'moodScore', 'summary', 'suggestions', 'hotProducts', 'answerIds'],
} as const;

/** The last `windowSec` of real chat, compact. Drops host lines, presets and copy-paste waves. No user ids leave this function. */
export function insightInput(messages: ChatMessage[], products: Product[], stats: LiveStats | null, tags: TagMap, now: number, previous?: string, windowSec = INSIGHT_WINDOW_SEC): InsightInput {
  const from = now - windowSec * 1000;
  const inWin = messages.filter((m) => !m.isHost && !m.isPreset && m.createdAt > from && m.createdAt <= now);
  const users = new Map<string, Set<string>>();
  for (const m of inWin) {
    const k = commentKey(m.text);
    (users.get(k) ?? users.set(k, new Set()).get(k)!).add(m.userId);
  }
  const real = inWin.filter((m) => (users.get(commentKey(m.text))?.size ?? 0) < 3).slice(-120);
  return {
    now,
    windowSec,
    comments: real.map((m) => ({
      id: m.id,
      t: Math.round((m.createdAt - from) / 1000),
      who: m.nickname.slice(0, 24),
      text: m.text.slice(0, 200),
      ...(m.badges.length ? { buyer: true } : {}),
      ...(tags[m.id] ? { mood: tags[m.id]!.mood, intent: tags[m.id]!.intent } : {}),
    })),
    products: products
      .filter((p) => p.index != null)
      .slice(0, 40)
      .map((p) => ({ no: p.index!, title: p.title.slice(0, 80), price: p.price, stock: p.stock, ...(p.pinned ? { pinned: true } : {}) })),
    stats: stats ? { viewers: stats.viewers, gmv: stats.gmv, itemsSold: stats.itemsSold } : undefined,
    previous,
  };
}

export function insightPrompt(input: InsightInput): string {
  const lines = input.comments.map((c, i) => `[m${i + 1}] +${c.t}s ${c.who}${c.buyer ? ' (buyer)' : ''}${c.mood ? ` {${c.mood}/${c.intent}}` : ''}: ${c.text}`);
  const prods = input.products.map((p) => `No.${p.no} ${p.title}${p.price ? ` · ${p.price}` : ''}${p.stock != null ? ` · stock ${p.stock}` : ''}${p.pinned ? ' · PINNED' : ''}`);
  return [
    `Chat from the last ${input.windowSec} seconds of the LIVE (${input.comments.length} real comments). Tags in {} come from a small on-device model and can be wrong.`,
    input.stats ? `Stats: ${input.stats.viewers ?? '?'} viewers, GMV ${input.stats.gmv ?? '?'}, ${input.stats.itemsSold ?? '?'} items sold.` : '',
    `Products:\n${prods.join('\n') || '(none loaded)'}`,
    input.previous ? `Previous summary: ${input.previous}` : '',
    `Comments:\n${lines.join('\n') || '(no comments)'}`,
    'Answer with the JSON object only.',
  ]
    .filter(Boolean)
    .join('\n\n');
}

const clamp = (x: number) => Math.max(-1, Math.min(1, x));

/** Pulls the insight JSON out of a model reply (bare JSON, fenced, or with prose around it). */
export function parseInsight(raw: unknown, meta: { provider: string; latencyMs: number; input: InsightInput }): ChatInsight {
  let obj: Record<string, unknown> | null = null;
  if (raw && typeof raw === 'object') obj = raw as Record<string, unknown>;
  else if (typeof raw === 'string') {
    const s = raw.trim();
    const start = s.indexOf('{');
    const end = s.lastIndexOf('}');
    if (start >= 0 && end > start) obj = JSON.parse(s.slice(start, end + 1));
  }
  if (!obj) throw new Error('no JSON in model reply');
  // The prompt labels comments m1..mN; map those back to message ids (raw ids are accepted too).
  const byLabel = new Map(input(meta).comments.map((c, i) => [`m${i + 1}`, c.id]));
  const ids = new Set(input(meta).comments.map((c) => c.id));
  const toId = (x: string) => byLabel.get(x.replace(/^\[|\]$/g, '')) ?? x;
  const nos = new Set(input(meta).products.map((p) => p.no));
  const okNo = (n: unknown) => (typeof n === 'number' && Number.isInteger(n) && (nos.size === 0 || nos.has(n)) ? n : undefined);
  const moods = new Set<string>([...MOODS, 'sales']);
  const suggestions: InsightSuggestion[] = (Array.isArray(obj.suggestions) ? obj.suggestions : [])
    .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object' && typeof (x as { title?: unknown }).title === 'string')
    .slice(0, 3)
    .map((x) => ({
      title: String(x.title).slice(0, 200),
      why: String(x.why ?? '').slice(0, 200),
      mood: (moods.has(String(x.mood)) ? x.mood : 'neutral') as InsightSuggestion['mood'],
      productNo: okNo(x.productNo),
      quote: typeof x.quote === 'string' && x.quote ? x.quote.slice(0, 200) : undefined,
    }));
  return {
    at: meta.input.now,
    provider: meta.provider,
    moodWord: typeof obj.moodWord === 'string' ? obj.moodWord : 'Mixed',
    moodScore: clamp(Number(obj.moodScore) || 0),
    summary: String(obj.summary ?? '').slice(0, 400),
    suggestions,
    hotProducts: (Array.isArray(obj.hotProducts) ? obj.hotProducts : [])
      .map((x: { productNo?: unknown; why?: unknown }) => ({ productNo: okNo(x?.productNo), why: String(x?.why ?? '').slice(0, 120) }))
      .filter((x): x is { productNo: number; why: string } => x.productNo != null)
      .slice(0, 5),
    answerIds: (Array.isArray(obj.answerIds) ? obj.answerIds : []).map((x) => toId(String(x))).filter((id) => ids.has(id)).slice(0, 5),
    latencyMs: meta.latencyMs,
    comments: meta.input.comments.length,
  };
}
const input = (m: { input: InsightInput }) => m.input;
