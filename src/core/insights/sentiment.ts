// Real-time chat mood, rule-based (Spanish + English, emoji). An LLM provider can replace classifyMood later
// behind the same signature. Pure and unit-tested.

import type { ChatMessage } from '../../adapters/types';
import { commentKey } from './comments';
import { looksLikeQuestion, MIN } from './basic';
import { requestType, type RequestType, type ProductMatcher } from './requests';
import type { TagMap } from '../ai/types';

export type Mood = 'excited' | 'positive' | 'confused' | 'frustrated' | 'hostile' | 'neutral';
export const MOODS: Mood[] = ['excited', 'positive', 'neutral', 'confused', 'frustrated', 'hostile'];

const norm = (t: string) =>
  t
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

const RULES: [Mood, RegExp][] = [
  ['hostile', /\b(estafa\w*|fraude|ratas?|mentiros\w*|basura|porquer\w*|mierda|pendej\w*|idiota|alv|ching\w*|scam\w*|fake|liars?|trash|garbage|no compren|don'?t buy)\b|🖕|🤡/],
  ['frustrated', /\b(no se (oye|escucha|ve)|sin (audio|sonido)|se (traba|congela)|lag|no me deja|no puedo|no sirve|no funciona|no llega|no me llego|no aparece|error|tarda\w*|caro|cara|muy caro|ya no hay|se acabo|agotad\w*|nunca|otra vez|me cobraron|reembolso|devolucion|not working|doesn'?t work|can'?t|expensive|refund|still waiting)\b|😡|😤|😠|🙄|😒/],
  ['confused', /\b(no entiendo|no entendi|como (se|le|lo|la)|cual(es)?|que es|que significa|donde|explica\w*|confus\w*|how (do|does|to)|what is|which one|i don'?t get)\b|🤔|😕|❓/],
  ['excited', /\b(lo quiero|la quiero|los quiero|quiero (uno|una|dos|el|la|los|las|mas)|lo necesito|ya compre|compre|comprado|ya pedi|ya lo tengo|me lo llevo|wow|uff|increible|ya quiero|que precio|regalado|lo ame|me encanta\w*|i want|bought|ordered|omg|amazing|take my money)\b|🔥|😍|🤩|🥰|🛒|💸|!!!/],
  ['positive', /\b(gracias|grax|bueno|buenisim\w*|excelente|me gusta\w*|me funciono|funciona(n)? (muy )?bien|recomiend\w*|lo mejor|bonit\w*|hermos\w*|linda|guapa|saludos|bendicion\w*|te amo|love|great|thank\w*|good|nice|works)\b|❤️|❤|💕|💖|👏|🙌|😊|🥹|👍/],
];

/** Mood of a message: the on-device model's tag when there is one, else the keyword rules. */
export function moodOf(m: Pick<ChatMessage, 'id' | 'text'>, tags?: TagMap): Mood {
  return tags?.[m.id]?.mood ?? classifyMood(m.text);
}

/** Request type of a message: model tag when there is one ('product' and 'none' mean no standalone type), else keywords. */
export function topicOf(m: Pick<ChatMessage, 'id' | 'text'>, tags?: TagMap): RequestType | null {
  const t = tags?.[m.id];
  if (!t) return requestType(m.text);
  return t.intent === 'none' ? null : t.intent;
}

/** Mood of one chat message (rule-based). */
export function classifyMood(text: string): Mood {
  const t = norm(text);
  for (const [mood, re] of RULES) if (re.test(t)) return mood;
  if (looksLikeQuestion(text)) return 'confused';
  return 'neutral';
}

export interface MoodReading {
  /** Messages counted (real comments only: no host, presets or repeated giveaway entries). */
  total: number;
  counts: Record<Mood, number>;
  /** Share of non-neutral messages per mood, 0..1. */
  share: Record<Mood, number>;
  /** Share in the previous window, for trend arrows. */
  prevShare: Record<Mood, number>;
  /** Positive minus negative, -1..1 (excited and positive count as positive). */
  score: number;
  prevScore: number | null;
  /** What each mood is mostly about: a request type and/or product number, with the latest example. */
  drivers: Partial<Record<Mood, MoodDriver>>;
}

export interface MoodDriver {
  topic?: RequestType;
  productNo?: number;
  count: number;
  example: string;
  lastAt: number;
}

const empty = (): Record<Mood, number> => ({ excited: 0, positive: 0, neutral: 0, confused: 0, frustrated: 0, hostile: 0 });

function realMessages(messages: ChatMessage[], from: number, to: number) {
  const inWin = messages.filter((m) => !m.isHost && !m.isPreset && m.createdAt > from && m.createdAt <= to);
  // Drop copy-paste waves (same text from 3+ viewers), they say nothing about mood.
  const users = new Map<string, Set<string>>();
  for (const m of inWin) {
    const k = commentKey(m.text);
    (users.get(k) ?? users.set(k, new Set()).get(k)!).add(m.userId);
  }
  return inWin.filter((m) => (users.get(commentKey(m.text))?.size ?? 0) < 3);
}

function tally(msgs: ChatMessage[], tags?: TagMap) {
  const counts = empty();
  for (const m of msgs) counts[moodOf(m, tags)]++;
  const nonNeutral = msgs.length - counts.neutral;
  const share = empty();
  for (const k of MOODS) if (k !== 'neutral') share[k] = nonNeutral ? counts[k] / nonNeutral : 0;
  const score = nonNeutral ? (counts.excited + counts.positive - counts.confused * 0.3 - counts.frustrated - counts.hostile * 1.5) / nonNeutral : 0;
  return { counts, share, score: Math.max(-1, Math.min(1, score)), nonNeutral };
}

/** Chat mood over the last `windowMs`, compared with the window before it. */
export function chatMood(messages: ChatMessage[], now = Date.now(), matcher?: ProductMatcher, windowMs = 3 * MIN, tags?: TagMap): MoodReading {
  const cur = realMessages(messages, now - windowMs, now);
  const prev = realMessages(messages, now - 2 * windowMs, now - windowMs);
  const a = tally(cur, tags);
  const b = tally(prev, tags);
  const drivers: Partial<Record<Mood, MoodDriver>> = {};
  const buckets = new Map<string, MoodDriver & { mood: Mood }>();
  for (const m of cur) {
    const mood = moodOf(m, tags);
    if (mood === 'neutral') continue;
    const t = topicOf(m, tags);
    const topic = (t === 'product' ? null : t) ?? undefined;
    const productNo = matcher?.match(m.text) ?? undefined;
    const key = `${mood}|${topic ?? ''}|${productNo ?? ''}`;
    const d = buckets.get(key) ?? { mood, topic, productNo, count: 0, example: m.text, lastAt: 0 };
    d.count++;
    if (m.createdAt >= d.lastAt) {
      d.lastAt = m.createdAt;
      d.example = m.text;
    }
    buckets.set(key, d);
  }
  for (const d of buckets.values()) {
    const best = drivers[d.mood];
    // Prefer a driver with a topic or product over a plain one with the same count.
    const rank = (x: MoodDriver) => x.count * 10 + (x.topic ? 2 : 0) + (x.productNo != null ? 1 : 0);
    if (!best || rank(d) > rank(best)) drivers[d.mood] = { topic: d.topic, productNo: d.productNo, count: d.count, example: d.example, lastAt: d.lastAt };
  }
  return { total: cur.length, counts: a.counts, share: a.share, prevShare: b.share, score: a.score, prevScore: b.nonNeutral ? b.score : null, drivers };
}
