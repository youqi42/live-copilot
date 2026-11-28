import { buildSayNext, SAY_NEXT_TTL_MS } from '../../src/ui/sell';
import type { ChatMessage, Product } from '../../src/adapters/types';
import type { PanelState } from '../../src/shared/protocol';

const NOW = 1_795_846_700_000;
const msg = (o: Partial<ChatMessage>): ChatMessage => ({ id: Math.random().toString(36), platform: 't', userId: 'u', nickname: 'n', text: '', createdAt: NOW, badges: [], badgeLabels: [], isHost: false, isPreset: false, ...o });
const pin: Product = { id: 'p1', title: 'Gomitas', index: 1, pinned: true, lowStock: false };
const state = (messages: ChatMessage[]) => ({ messages, products: [pin], done: {} }) as unknown as PanelState;

describe('Say next expiry', () => {
  it('shows a question for 15s after its latest comment, then drops it', () => {
    const s = state([msg({ userId: 'a', text: 'como se toma?', createdAt: NOW - 5_000 })]);
    const [it] = buildSayNext(s, NOW, pin);
    expect(it!.expiresAt).toBe(NOW - 5_000 + SAY_NEXT_TTL_MS);
    expect(buildSayNext(s, NOW + 11_000, pin)).toHaveLength(0);
  });
  it('a new viewer asking again brings it back', () => {
    const s = state([msg({ userId: 'a', text: 'como se toma?', createdAt: NOW - 60_000 }), msg({ userId: 'b', text: 'Como se toma??', createdAt: NOW - 1_000 })]);
    expect(buildSayNext(s, NOW, pin)[0]!.meta).toContain('2 viewers');
  });
  it('cart nudge also expires 15s after the latest cart signal', () => {
    const s = state([msg({ userId: 'a', cartProductNos: [1], createdAt: NOW - 20_000 }), msg({ userId: 'b', cartProductNos: [1], createdAt: NOW - 3_000 })]);
    expect(buildSayNext(s, NOW, pin).map((i) => i.kind)).toEqual(['nudge']);
    expect(buildSayNext(s, NOW + 13_000, pin)).toHaveLength(0);
  });
});
