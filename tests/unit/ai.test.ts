import { describe, expect, it } from 'vitest';
import { buildIndex, classify, KEYWORD_BONUS } from '../../src/core/ai/knn';
import { insightInput, insightPrompt, parseInsight } from '../../src/core/ai/insight';
import { chatMood } from '../../src/core/insights/sentiment';
import { viewerRequests } from '../../src/core/insights/requests';
import type { ChatMessage } from '../../src/adapters/types';
import type { TagMap } from '../../src/core/ai/types';

const msg = (id: string, text: string, at: number, extra: Partial<ChatMessage> = {}): ChatMessage => ({ id, platform: 't', userId: 'u' + id, nickname: 'N' + id, text, createdAt: at, badges: [], badgeLabels: [], isHost: false, isPreset: false, ...extra });

describe('knn classifier', () => {
  const idx = buildIndex({ a: ['x', 'y'], b: ['z'] }, [[1, 0], [0.9, 0.1], [0, 1]]);
  it('picks the nearest label', () => {
    expect(classify(idx, [0.95, 0.05]).label).toBe('a');
    expect(classify(idx, [0.1, 0.9]).label).toBe('b');
  });
  it('keyword bonus breaks near-ties only', () => {
    const tie = [0.7071, 0.7071];
    const base = classify(idx, tie);
    expect(base.conf).toBeLessThan(KEYWORD_BONUS);
    expect(classify(idx, tie, 'b').label).toBe('b');
    expect(classify(idx, [1, 0], 'b').label).toBe('a');
  });
  it('rejects a vector count mismatch', () => {
    expect(() => buildIndex({ a: ['x'] }, [])).toThrow();
  });
});

describe('tags replace keywords', () => {
  const now = 1_000_000;
  const msgs = [msg('1', 'jajaja', now - 5000), msg('2', 'ok', now - 4000), msg('3', 'mmm', now - 3000)];
  it('chatMood uses model tags when present, keywords otherwise', () => {
    expect(chatMood(msgs, now).counts.neutral).toBe(3);
    const tags: TagMap = { '1': { mood: 'hostile', intent: 'none', moodConf: 0.1, intentConf: 0.1, by: 'model' } };
    const r = chatMood(msgs, now, undefined, undefined, tags);
    expect(r.counts.hostile).toBe(1);
    expect(r.counts.neutral).toBe(2);
  });
  it('viewerRequests takes the tagged intent, products still come from the matcher', () => {
    const m = [msg('1', 'no me llega nada del 9', now - 1000)];
    const catalog = [{ no: 9, title: 'Colágeno fresa' }];
    const tags: TagMap = { '1': { mood: 'frustrated', intent: 'shipping', moodConf: 0.1, intentConf: 0.1, by: 'model' } };
    const r = viewerRequests([], now, {}, m, catalog, undefined, tags);
    expect(r[0]?.productNo).toBe(9);
    expect(r[0]?.type).toBe('shipping');
  });
  it("a 'none' tag drops a keyword false positive", () => {
    const m = [msg('1', 'ya me llegó y me encantó', now - 1000)];
    expect(viewerRequests([], now, {}, m, []).length).toBe(1); // keywords: shipping
    const tags: TagMap = { '1': { mood: 'positive', intent: 'none', moodConf: 0.1, intentConf: 0.1, by: 'model' } };
    expect(viewerRequests([], now, {}, m, [], undefined, tags).length).toBe(0);
  });
});

describe('insight prompt and parser', () => {
  const now = 2_000_000;
  const msgs = [
    msg('a', 'no me sale el cupón', now - 10_000, { badges: ['in_cart'] as ChatMessage['badges'] }),
    msg('b', 'cómo se toma el 9?', now - 5000),
    msg('h', 'hola a todos', now - 4000, { isHost: true }),
    msg('old', 'viejo', now - 120_000),
  ];
  const products = [{ id: 'p9', index: 9, title: 'Colágeno', pinned: true, lowStock: false }];
  const input = insightInput(msgs, products, null, {}, now);
  it('keeps the last minute of real comments, no user ids', () => {
    expect(input.comments.map((c) => c.id)).toEqual(['a', 'b']);
    expect(JSON.stringify(input)).not.toContain('"userId"');
    expect(input.comments[0]?.buyer).toBe(true);
    expect(insightPrompt(input)).toContain('No.9 Colágeno');
  });
  it('parses fenced JSON and drops unknown ids and product numbers', () => {
    const raw = 'Here:\n```json\n{"moodWord":"Tense","moodScore":-3,"summary":"Coupon issues.","suggestions":[{"title":"Explain the coupon","why":"2 asks","mood":"frustrated","productNo":42},{"title":"Demo No.9","why":"how to take","mood":"confused","productNo":9}],"hotProducts":[{"productNo":9,"why":"how-to"},{"productNo":7,"why":"x"}],"answerIds":["m2","zzz"]}\n```';
    const r = parseInsight(raw, { provider: 't', latencyMs: 5, input });
    expect(r.moodScore).toBe(-1);
    expect(r.suggestions[0]?.productNo).toBeUndefined();
    expect(r.suggestions[1]?.productNo).toBe(9);
    expect(r.hotProducts).toEqual([{ productNo: 9, why: 'how-to' }]);
    expect(r.answerIds).toEqual(['b']);
  });
  it('throws when there is no JSON', () => {
    expect(() => parseInsight('sorry', { provider: 't', latencyMs: 1, input })).toThrow();
  });
});
