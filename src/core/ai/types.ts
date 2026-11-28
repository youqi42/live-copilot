// Interfaces for inference-based chat analysis. Two layers, both swappable:
//  1. CommentTagger: tags every comment with mood + intent (on-device model, keywords as fallback).
//  2. LlmProvider: reads the last minute of chat every few seconds and writes a mood summary and
//     suggestions for the host (local build: Claude Code CLI via the native helper; commercial build:
//     Anthropic API through a key-holding proxy, not built yet).

import type { Mood } from '../insights/sentiment';
import type { RequestType } from '../insights/requests';

export type Intent = RequestType | 'none';
export const INTENTS: Intent[] = ['product', 'restock', 'price', 'howto', 'shipping', 'checkout', 'giveaway', 'shoutout', 'show', 'none'];

export interface CommentTag {
  mood: Mood;
  intent: Intent;
  /** Gap between the best and second-best label, 0..1. Higher is surer. */
  moodConf: number;
  intentConf: number;
  by: 'model' | 'keywords';
}

/** Tags keyed by ChatMessage.id. */
export type TagMap = Record<string, CommentTag>;

export interface TaggerStatus {
  state: 'off' | 'loading' | 'ready' | 'error';
  /** 0..1 while the model downloads (first run only, then cached). */
  progress?: number;
  model?: string;
  detail?: string;
  /** Average ms per comment over recent batches. */
  msPerComment?: number;
  tagged: number;
}

export interface InsightSuggestion {
  title: string;
  why: string;
  mood: Mood | 'sales';
  productNo?: number;
  quote?: string;
}

/** What the LLM layer returns for one window of chat. */
export interface ChatInsight {
  at: number;
  provider: string;
  /** One word for the room: Hyped, Upbeat, Mixed, Confused, Tense, Hostile, Quiet. */
  moodWord: string;
  /** -1..1 */
  moodScore: number;
  /** One or two sentences for the host. */
  summary: string;
  suggestions: InsightSuggestion[];
  /** Products viewers are asking about, most wanted first. */
  hotProducts: { productNo: number; why: string }[];
  /** Comment ids the model flagged as needing an answer on air. */
  answerIds: string[];
  latencyMs: number;
  /** Comments in the window it read. */
  comments: number;
}

/** Compact chat window the LLM reads. Only text, nicknames and product titles: no user ids. */
export interface InsightInput {
  now: number;
  windowSec: number;
  comments: { id: string; t: number; who: string; text: string; buyer?: boolean; mood?: Mood; intent?: Intent }[];
  products: { no: number; title: string; price?: string; stock?: number; pinned?: boolean }[];
  stats?: { viewers?: number; gmv?: number; itemsSold?: number };
  /** The previous summary, so the model can say what changed. */
  previous?: string;
}

export interface ProviderStatus {
  ok: boolean;
  detail: string;
}

export interface LlmProvider {
  readonly id: string;
  readonly name: string;
  check(): Promise<ProviderStatus>;
  analyze(input: InsightInput): Promise<ChatInsight>;
  /** One-off structured task with its own instructions (e.g. the 5-minute summary bullets). Returns parsed JSON. */
  json(task: { system: string; prompt: string; schema: object; timeoutMs: number }): Promise<unknown>;
}

export interface AiState {
  flavor: 'local' | 'commercial';
  tagger: TaggerStatus;
  tags: TagMap;
  llm: { enabled: boolean; provider: string; status: ProviderStatus | null; busy: boolean; lastError?: string; intervalSec: number; model: string };
  insight: ChatInsight | null;
}

export interface AiSettings {
  /** Run the on-device tagger. */
  tagger: boolean;
  /** Run the LLM layer (local: Claude Code on this Mac). */
  llm: boolean;
  intervalSec: number;
  /** Model alias passed to the provider (local: claude --model). */
  model: string;
}

export const DEFAULT_AI_SETTINGS: AiSettings = { tagger: true, llm: false, intervalSec: 10, model: 'haiku' };
