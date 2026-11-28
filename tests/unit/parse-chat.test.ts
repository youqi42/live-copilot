import { badgesFrom, createPresetDetector, isHostMessage, parseReplyTarget, toChatMessage } from '../../src/adapters/tiktok/parse-chat';
import type { RawChatMessage } from '../../src/shared/protocol';
import anon from '../fixtures/comments.es.anon.json';

const raw = (over: Partial<RawChatMessage>): RawChatMessage => ({
  id: '1', userId: 'u1', nickName: 'n', comment: 'hola', createTime: 1_000_000, badgeStrings: [], ...over,
});

describe('badges', () => {
  it('maps Chinese badge labels to buyer badges', () => {
    expect(badgesFrom(['购物车中的商品', '常客', '直播客户']).sort()).toEqual(['bought_this_live', 'in_cart', 'regular']);
  });
  it('ignores unknown labels', () => {
    expect(badgesFrom(['Level 12', 'fan'])).toEqual([]);
  });
});

describe('host replies', () => {
  it('detects host by badge label and parses @target', () => {
    const r = raw({ comment: '@buyer_ana yes mañana vuelve', badgeStrings: ['Host'] });
    expect(isHostMessage(r)).toBe(true);
    const m = toChatMessage(r, createPresetDetector());
    expect(m.isHost).toBe(true);
    expect(m.replyToUsername).toBe('buyer_ana');
  });
  it('detects host by known host user id', () => {
    expect(isHostMessage(raw({ userId: 'h1' }), 'h1')).toBe(true);
  });
  it('parseReplyTarget handles dots and dashes', () => {
    expect(parseReplyTarget('@ana.m-22 si')).toBe('ana.m-22');
    expect(parseReplyTarget('si @ana')).toBeUndefined();
  });
});

describe('preset comments', () => {
  it('flags the known Spanish preset', () => {
    const d = createPresetDetector();
    expect(d.isPreset(raw({ comment: '¡Las mejores ofertas ya están aquí!' }))).toBe(true);
  });
  it('learns a new preset when many users send the same text', () => {
    const d = createPresetDetector([], 4);
    const text = 'Best deals are here right now!';
    const results = [1, 2, 3, 4, 5].map((i) => d.isPreset(raw({ id: String(i), userId: 'u' + i, comment: text, createTime: 1_000_000 + i })));
    expect(results).toEqual([false, false, false, true, true]);
  });
  it('does not learn a repeated question as a preset', () => {
    const d = createPresetDetector([], 3);
    const results = [1, 2, 3, 4].map((i) => d.isPreset(raw({ userId: 'u' + i, comment: 'cuando vuelve el de fresa??' })));
    expect(results.every((x) => !x)).toBe(true);
  });
  it('never marks host messages as preset', () => {
    const m = toChatMessage(raw({ comment: '¡Las mejores ofertas ya están aquí!', badgeStrings: ['Host'] }), createPresetDetector());
    expect(m.isPreset).toBe(false);
  });
});

describe('anonymized Black Friday sample', () => {
  it('normalizes every fixture message', () => {
    const d = createPresetDetector();
    const msgs = (anon as RawChatMessage[]).map((r) => toChatMessage(r, d));
    expect(msgs.length).toBe((anon as unknown[]).length);
    const presets = msgs.filter((m) => m.isPreset).length;
    expect(presets).toBeGreaterThan(0);
    // Nickname with 🐍 is a buyer, kept as-is (rules never read nicknames).
    const snake = msgs.find((m) => m.nickname.includes('🐍'));
    expect(snake?.badges).toContain('bought_this_live');
  });
});

describe('structured badges (real shapes, 2026-11-28)', () => {
  it('reads cart product numbers, purchase count and follower', () => {
    const m = toChatMessage(
      raw({
        badgeStrings: ['购物车中的商品', '常客', '直播客户', '粉丝'],
        badges: [
          { type: 1, text: '购物车中的商品', tooltip: '购物车中的商品：9, 75, 11 号和其他 2 件商品已在你的商品列表中' },
          { type: 3, text: '常客', tooltip: '已购买 2 次' },
          { type: 2, text: '直播客户', tooltip: '购买过你的商品。' },
          { type: 5, text: '粉丝', tooltip: '已关注 445 天' },
        ],
      }),
      createPresetDetector(),
    );
    expect(m.cartProductNos).toEqual([9, 75, 11]);
    expect(m.cartMoreCount).toBe(2);
    expect(m.purchaseCount).toBe(2);
    expect(m.isFollower).toBe(true);
    expect(m.badges.sort()).toEqual(['bought_this_live', 'in_cart', 'regular']);
  });
  it('handles a single cart item with no "others"', () => {
    const m = toChatMessage(raw({ badges: [{ type: 1, text: '购物车中的商品', tooltip: '购物车中的商品：14 号商品已在你的商品列表中' }] }), createPresetDetector());
    expect(m.cartProductNos).toEqual([14]);
    expect(m.cartMoreCount).toBeUndefined();
  });
});
