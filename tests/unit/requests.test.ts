import { productRequests, REQUEST_TTL_MS } from '../../src/core/insights/requests';
import type { ActivityEvent } from '../../src/adapters/types';

const NOW = 1_795_846_700_000;
const req = (no: number, nick: string, ago: number, count = 1): ActivityEvent => ({ id: Math.random().toString(36), kind: 'request', text: '', nickname: nick, productNo: no, productTitle: 'P' + no, createdAt: NOW - ago, count });

describe('product requests', () => {
  it('groups asks per product, most asked first, and expires 2 min after the latest ask', () => {
    const a = [req(37, 'Ana', 100_000), req(37, 'Bea', 10_000, 2), req(1, 'Cris', 30_000), req(12, 'Old', REQUEST_TTL_MS + 1)];
    const r = productRequests(a, NOW);
    expect(r.map((x) => [x.productNo, x.asks, x.names.length])).toEqual([[37, 3, 2], [1, 1, 1]]);
    expect(r[0]!.expiresAt).toBe(NOW - 10_000 + REQUEST_TTL_MS);
    expect(productRequests(a, NOW + REQUEST_TTL_MS - 20_000).map((x) => x.productNo)).toEqual([37]);
  });
  it('Done hides earlier asks but a new ask brings the product back', () => {
    const a = [req(9, 'Ana', 20_000)];
    expect(productRequests(a, NOW, { 'req:9': { at: NOW - 5_000 } })).toHaveLength(0);
    expect(productRequests([...a, req(9, 'Bea', 1_000)], NOW, { 'req:9': { at: NOW - 5_000 } })[0]!.asks).toBe(1);
  });
});
