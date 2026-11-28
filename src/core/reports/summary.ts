// 5-minute operator summary. Pure: built from session data for a time window.
// Bullets come from a template; an LLM writer (local Claude helper or API) can replace them
// through SummaryWriter, with the template as fallback.

import type { ActivityEvent, ChatMessage, LiveStats, Product } from '../../adapters/types';
import type { StatsSample } from '../insights/basic';
import { looksLikeQuestion, pinnedProduct, questionKey } from '../insights/basic';
import { splitComments } from '../insights/comments';
import { buildCatalog, productMatcher, REQUEST_LABELS, viewerRequests, type ViewerRequest } from '../insights/requests';
import { chatMood, classifyMood, type Mood } from '../insights/sentiment';
import { makeLabeler } from '../products/label';

export const SUMMARY_INTERVAL_MS = 5 * 60_000;

export interface SummaryInput {
  messages: ChatMessage[];
  activity: ActivityEvent[];
  products: Product[];
  stats: LiveStats | null;
  statsHistory: StatsSample[];
  /** Moderation results for the window, filled by the Moderation module (read-only until then). */
  moderation?: { muted: { nickname: string; reason: string }[]; enabled: boolean };
}

export interface SummaryReport {
  id: string;
  from: number;
  to: number;
  /** Three lines for the operator. */
  bullets: string[];
  bulletsBy: 'template' | 'llm';
  sales: { gmv?: number; gmvDelta?: number; itemsDelta?: number; orders: number; viewers?: number; viewersPeak?: number; viewersChange?: number | null; topProducts: { no: number; title?: string; orders: number }[] };
  requests: { label: string; productNo?: number; title?: string; viewers: number; sample?: string }[];
  mood: { word: string; score: number; share: Partial<Record<Mood, number>>; driver?: string; total: number };
  questions: { text: string; viewers: number }[];
  readOnAir: { nickname: string; text: string; buyer: boolean }[];
  flags: string[];
  moderation: { enabled: boolean; muted: { nickname: string; reason: string }[] };
  /** Plain text for Slack, Lark or WhatsApp. */
  text: string;
}

export interface SummaryWriter {
  /** Return exactly 3 short bullets, or throw to fall back to the template. */
  bullets(report: SummaryReport): Promise<string[]>;
}

const money = (n?: number) => (n == null ? '–' : '$' + Math.round(n).toLocaleString('en-US'));
const signed = (n: number, f: (x: number) => string) => (n >= 0 ? '+' : '−') + f(Math.abs(n));
const hhmm = (t: number) => new Date(t).toTimeString().slice(0, 5);

function moodWord(r: ReturnType<typeof chatMood>): string {
  const nonNeutral = r.total - r.counts.neutral;
  if (nonNeutral < 3) return 'quiet';
  if (r.share.hostile >= 0.2) return 'hostile';
  if (r.share.frustrated + r.share.hostile >= 0.35) return 'tense';
  if (r.share.confused >= 0.35) return 'confused';
  if (r.share.excited >= 0.35) return 'hyped';
  if (r.score >= 0.4) return 'upbeat';
  return 'mixed';
}


export function buildSummary(input: SummaryInput, from: number, to: number): SummaryReport {
  const win = to - from;
  const msgs = input.messages.filter((m) => m.createdAt > from && m.createdAt <= to);
  const acts = input.activity.filter((a) => a.createdAt > from && a.createdAt <= to);

  // Sales
  const hist = input.statsHistory.filter((s) => s.at <= to);
  const startS = [...hist].reverse().find((s) => s.at <= from) ?? hist.find((s) => s.at > from);
  const endS = hist.at(-1);
  const inWin = hist.filter((s) => s.at > from);
  const gmvDelta = startS?.gmv != null && endS?.gmv != null ? endS.gmv - startS.gmv : undefined;
  const itemsDelta = startS?.itemsSold != null && endS?.itemsSold != null ? endS.itemsSold - startS.itemsSold : undefined;
  const viewersPeak = inWin.reduce<number | undefined>((m, s) => (s.viewers != null && (m == null || s.viewers > m) ? s.viewers : m), undefined);
  const viewersChange = startS?.viewers && endS?.viewers != null ? (endS.viewers - startS.viewers) / startS.viewers : null;
  const orders = acts.filter((a) => a.kind === 'purchase');
  const byNo = new Map<number, { no: number; title?: string; orders: number }>();
  for (const o of orders) if (o.productNo != null) {
    const x = byNo.get(o.productNo) ?? { no: o.productNo, title: o.productTitle, orders: 0 };
    x.orders++;
    byNo.set(o.productNo, x);
  }
  const topProducts = [...byNo.values()].sort((a, b) => b.orders - a.orders).slice(0, 3);

  // Requests, mood, questions
  const catalog = buildCatalog(input.products, input.activity);
  const matcher = productMatcher(catalog);
  const L = makeLabeler(catalog);
  const reqLabel = (r: ViewerRequest) => (r.productNo != null ? L(r.productNo, r.title) : REQUEST_LABELS[r.type]);
  const reqs = viewerRequests(acts, to, {}, msgs, catalog, win).slice(0, 5);
  const mood = chatMood(msgs, to, matcher, win);
  const word = moodWord(mood);
  const worst = (['hostile', 'frustrated', 'confused', 'excited'] as Mood[]).find((m) => mood.drivers[m] && mood.counts[m] >= 2);
  const drv = worst ? mood.drivers[worst] : undefined;
  const driver = drv ? `${worst}${drv.topic ? ' about ' + (REQUEST_LABELS[drv.topic] ?? drv.topic).toLowerCase() : ''}${drv.productNo != null ? ' (' + L(drv.productNo) + ')' : ''}` : undefined;

  const real = splitComments(msgs, to, { windowMs: win, realLimit: 1000 }).real;
  const qGroups = new Map<string, { text: string; users: Set<string> }>();
  for (const m of real) if (looksLikeQuestion(m.text)) {
    const k = questionKey(m.text);
    const g = qGroups.get(k) ?? { text: m.text, users: new Set<string>() };
    g.users.add(m.userId);
    qGroups.set(k, g);
  }
  const questions = [...qGroups.values()].sort((a, b) => b.users.size - a.users.size).slice(0, 3).map((g) => ({ text: g.text, viewers: g.users.size }));

  const readOnAir = real
    .filter((m) => ['positive', 'excited'].includes(classifyMood(m.text)) && m.text.trim().length >= 8)
    .sort((a, b) => Number(b.badges.length > 0) - Number(a.badges.length > 0) || b.text.length - a.text.length)
    .slice(0, 3)
    .map((m) => ({ nickname: m.nickname, text: m.text, buyer: m.badges.length > 0 }));

  // Flags for the producer
  const flags: string[] = [];
  const checkout = reqs.find((r) => r.type === 'checkout');
  if (checkout && checkout.chatAsks >= 2) flags.push(`${checkout.chatAsks} viewers can't buy or the coupon fails`);
  if (mood.counts.hostile >= 3) flags.push(`Hostile wave: ${mood.counts.hostile} hostile comments`);
  if (viewersChange != null && viewersChange <= -0.1) flags.push(`Viewers down ${Math.round(-viewersChange * 100)}%`);
  if (gmvDelta === 0 && inWin.length >= 3) flags.push('No sales in the last 5 min');
  const pin = pinnedProduct(input.products);
  if (pin?.lowStock && pin.stock != null) flags.push(`Pinned ${pin.index != null ? L(pin.index, pin.title) : L.nameOf(null, pin.title)} low stock: ${pin.stock} left`);
  const ship = reqs.find((r) => r.type === 'shipping');
  if (ship && ship.chatAsks >= 3) flags.push(`${ship.chatAsks} viewers asking about shipping`);
  if (input.stats?.platformSuggestion) flags.push(`TikTok: ${input.stats.platformSuggestion}`);

  const bullets = [
    `Sales ${gmvDelta != null ? signed(gmvDelta, money) : '–'} GMV, ${orders.length} orders${topProducts[0] ? `, best ${L(topProducts[0].no, topProducts[0].title)} (${topProducts[0].orders})` : ''}. Viewers ${endS?.viewers ?? '–'}${viewersChange != null ? ` (${signed(Math.round(viewersChange * 100), (x) => x + '%')})` : ''}.`,
    reqs[0] ? `Most asked: ${reqLabel(reqs[0])} (${reqs[0].asks} ${reqs[0].asks === 1 ? 'viewer' : 'viewers'})${reqs[1] ? `, then ${reqLabel(reqs[1])}` : ''}.` : 'No clear requests from chat.',
    `Chat is ${word}${driver ? `, mostly ${driver}` : ''}.${flags[0] ? ' Watch: ' + flags[0] + '.' : ''}`,
  ];

  const report: SummaryReport = {
    id: 'sum-' + to,
    from,
    to,
    bullets,
    bulletsBy: 'template',
    sales: { gmv: endS?.gmv, gmvDelta, itemsDelta, orders: orders.length, viewers: endS?.viewers, viewersPeak, viewersChange, topProducts },
    requests: reqs.map((r) => ({ label: REQUEST_LABELS[r.type], productNo: r.productNo, title: r.productNo != null ? L(r.productNo, r.title) : r.title, viewers: r.asks, sample: r.samples[0] })),
    mood: { word, score: mood.score, share: mood.share, driver, total: mood.total },
    questions,
    readOnAir,
    flags,
    moderation: { enabled: input.moderation?.enabled ?? false, muted: input.moderation?.muted ?? [] },
    text: '',
  };
  report.text = summaryText(report);
  return report;
}

/** Plain text that pastes cleanly into Slack, Lark or WhatsApp (bold with *, bullets with •). */
export function summaryText(r: SummaryReport): string {
  const lines = [`*LIVE summary ${hhmm(r.from)}–${hhmm(r.to)}*`, ...r.bullets.map((b) => '• ' + b)];
  if (r.flags.length) lines.push('', '*Flags*', ...r.flags.map((f) => '• ' + f));
  if (r.requests.length) lines.push('', '*Requests*', ...r.requests.map((q) => `• ${q.productNo != null ? `${q.title ?? '#' + q.productNo} (${q.label.toLowerCase()})` : q.label}: ${q.viewers}${q.sample ? ` – “${q.sample}”` : ''}`));
  if (r.questions.length) lines.push('', '*Buyer questions*', ...r.questions.map((q) => `• “${q.text}” (${q.viewers})`));
  if (r.readOnAir.length) lines.push('', '*Read on air*', ...r.readOnAir.map((c) => `• ${c.nickname}: “${c.text}”`));
  lines.push('', `*Moderation* ${r.moderation.enabled ? `${r.moderation.muted.length} muted${r.moderation.muted.length ? ': ' + r.moderation.muted.map((m) => m.nickname).join(', ') : ''}` : 'read-only (no mutes)'}`);
  return lines.join('\n');
}

/** Replace template bullets with an LLM's when a writer is available; keep the template on any failure. */
export async function withWriter(report: SummaryReport, writer?: SummaryWriter, timeoutMs = 20_000): Promise<SummaryReport> {
  if (!writer) return report;
  try {
    const bullets = await Promise.race([writer.bullets(report), new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), timeoutMs))]);
    if (!Array.isArray(bullets) || bullets.length < 1 || bullets.some((b) => typeof b !== 'string' || !b.trim())) return report;
    const next = { ...report, bullets: bullets.slice(0, 3).map((b) => b.trim()), bulletsBy: 'llm' as const };
    return { ...next, text: summaryText(next) };
  } catch {
    return report;
  }
}
