import { answeredQuestions, productIdsFor, basicAlerts, buyerCallouts, demandByProduct, looksLikeQuestion, questionKey, recentQuestions, statChange } from '../../src/core/insights/basic';
import type { ActivityEvent, ChatMessage, Product } from '../../src/adapters/types';

const NOW = 1_795_846_700_000;
const msg = (o: Partial<ChatMessage>): ChatMessage => ({ id: Math.random().toString(36), platform: 't', userId: 'u', nickname: 'n', text: '', createdAt: NOW - 30_000, badges: [], badgeLabels: [], isHost: false, isPreset: false, ...o });
const ev = (o: Partial<ActivityEvent>): ActivityEvent => ({ id: Math.random().toString(36), kind: 'product_view', text: '', createdAt: NOW - 60_000, ...o });

describe('questions', () => {
  it('detects Spanish and English questions', () => {
    for (const q of ['cuando vuelve el de fresa', 'como se toma?', 'cuánto cuesta', 'hay de mango', 'tienen talla M', 'does it work', '¿es original?']) expect(looksLikeQuestion(q)).toBe(true);
    for (const s of ['ya compré', 'me encanta', 'hola', '🤣🤣']) expect(looksLikeQuestion(s)).toBe(false);
  });
  it('groups the same question across spellings and ranks buyers higher', () => {
    const groups = recentQuestions(
      [
        msg({ userId: 'a', text: 'cuando vuelve el de fresa??' }),
        msg({ userId: 'b', text: 'Cuándo vuelve el de fresa?', badges: ['in_cart'] }),
        msg({ userId: 'c', text: 'como se toma?' }),
        msg({ userId: 'c', text: 'como se toma?' }),
        msg({ userId: 'd', text: 'cuando vuelve el de fresa', isPreset: true }),
        msg({ userId: 'h', text: '@a mañana vuelve?', isHost: true }),
      ],
      NOW,
    );
    expect(groups[0]!.users).toEqual(['a', 'b']);
    expect(groups[0]!.buyers).toBe(1);
    expect(groups[1]!.users).toEqual(['c']);
  });
  it('drops a group marked answered until a newer question arrives', () => {
    const key = questionKey('como se toma?');
    const answered = new Map([[key, NOW - 10_000]]);
    expect(recentQuestions([msg({ text: 'como se toma?', createdAt: NOW - 20_000 })], NOW, undefined, answered)).toHaveLength(0);
    expect(recentQuestions([msg({ text: 'como se toma?', createdAt: NOW - 5_000 })], NOW, undefined, answered)).toHaveLength(1);
  });
});

describe('demand by product', () => {
  it('counts views, carts, purchases in the window and compares with the previous one', () => {
    const d = demandByProduct(
      [
        ev({ productNo: 9, kind: 'product_view', count: 4 }),
        ev({ productNo: 9, kind: 'add_to_cart' }),
        ev({ productNo: 1, kind: 'purchase' }),
        ev({ productNo: 1, kind: 'purchase', createdAt: NOW - 15 * 60_000 }),
        ev({ productNo: 1, kind: 'purchase', createdAt: NOW - 15 * 60_000 }),
        ev({ productNo: 1, kind: 'purchase', createdAt: NOW - 15 * 60_000 }),
      ],
      NOW,
    );
    expect(d[0]).toMatchObject({ productNo: 9, views: 4, carts: 1, score: 7, trend: 'up' });
    expect(d[1]).toMatchObject({ productNo: 1, purchases: 1, prevPurchases: 3, trend: 'down' });
  });
});

describe('buyer callouts', () => {
  it('keeps buyers only, prefers their questions and cart holders', () => {
    const c = buyerCallouts(
      [
        msg({ userId: 'x', nickname: 'X', text: 'hola', badges: [] }),
        msg({ userId: 'm', nickname: 'Mari', text: 'como se toma?', badges: ['in_cart'], cartProductNos: [9] }),
        msg({ userId: 'm', nickname: 'Mari', text: 'gracias', badges: ['in_cart'], cartProductNos: [9], createdAt: NOW - 10_000 }),
        msg({ userId: 'l', nickname: 'Lupita', text: 'ya compré', badges: ['bought_this_live'] }),
      ],
      NOW,
    );
    expect(c.map((x) => x.nickname)).toEqual(['Mari', 'Lupita']);
    expect(c[0]!.text).toBe('como se toma?');
  });
});

describe('alerts', () => {
  it('flags viewer drop, flat GMV and low pinned stock', () => {
    const hist = [
      { at: NOW - 5 * 60_000, viewers: 1000, gmv: 500 },
      { at: NOW - 3.9 * 60_000, viewers: 1000, gmv: 500 },
      { at: NOW, viewers: 900, gmv: 500 },
    ];
    expect(statChange(hist, 'viewers', 3 * 60_000, NOW)).toBeCloseTo(-0.1);
    const pin: Product = { id: 'p', title: 'x', pinned: true, stock: 5, lowStock: true };
    const ids = basicAlerts({ at: NOW, platformSuggestion: 'Pin product No. 1' }, hist, [pin], NOW).map((a) => a.id);
    expect(ids).toEqual(['viewers-drop', 'gmv-flat', 'low-stock', 'tiktok-suggestion']);
  });
});

describe('shared item ids and cues', () => {
  it('gives question groups and call-outs stable ids with cues', () => {
    const [g] = recentQuestions([msg({ userId: 'a', nickname: 'Ana', text: 'cuanto cuesta el No.9?' })], NOW);
    expect(g!.id).toBe('q:' + questionKey('cuanto cuesta el No.9?'));
    expect(g!.cues.userNames).toEqual(['Ana']);
    expect(g!.cues.keywords.length).toBeGreaterThan(0);
    expect(productIdsFor(g!.products, [{ id: 'p9', title: 'x', index: 9, pinned: false, lowStock: false }])).toEqual(['p9']);
    const [c] = buyerCallouts([msg({ userId: 'm', nickname: 'Mari', text: 'hola', badges: ['in_cart'] })], NOW);
    expect(c!.id).toBe('buyer:m');
    expect(c!.cues.userNames).toEqual(['Mari']);
  });
  it('maps done records back to answered questions', () => {
    const m = answeredQuestions({ 'q:abc': { at: 5 }, 'buyer:x': { at: 6 }, 'nudge:p': { at: 7 } });
    expect([...m]).toEqual([['abc', 5]]);
  });
});
