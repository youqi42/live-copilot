// @vitest-environment jsdom
import { findDataArray, findLists, flattenStrings, isChatItem, toRawChat } from '../../src/adapters/tiktok/fiber';

function makeList(doc: Document, rows: string[], data: unknown[], depth = 8) {
  const list = doc.createElement('div');
  list.className = 'arco-list-content arco-list-virtual';
  for (const r of rows) {
    const row = doc.createElement('div');
    row.textContent = r;
    let f: Record<string, unknown> = { return: { memoizedProps: { actionHandler: () => {} }, return: null }, memoizedProps: { data } };
    for (let i = 0; i < depth - 1; i++) f = { return: f, memoizedProps: {} };
    (row as unknown as Record<string, unknown>)['__reactFiber$abc'] = f;
    list.appendChild(row);
  }
  doc.body.appendChild(list);
  return list;
}

const el = (id: string, comment: string, extra: Record<string, unknown> = {}) => ({ props: { message: { id, userId: 'u' + id, nickName: 'N' + id, comment, createTime: 1700000000, badges: [{ text: { default_pattern: '常客' } }], ...extra } } });

describe('fiber reader', () => {
  beforeEach(() => (document.body.innerHTML = ''));

  it('finds the messages array ~8 levels up and reports actionHandler without calling it', () => {
    const data = [el('1', 'hola'), el('2', 'que tal')];
    const list = makeList(document, ['a', 'b'], data);
    const hit = findDataArray(list, isChatItem);
    expect(hit?.items).toBe(data);
    expect(hit?.depth).toBe(7);
    expect(hit?.hasActionHandler).toBe(true);
  });

  it('returns null when the shape changed', () => {
    const list = makeList(document, ['a'], [{ props: { notMessage: 1 } }]);
    expect(findDataArray(list, isChatItem)).toBeNull();
  });

  it('separates chat from activity by purchase text', () => {
    makeList(document, ['Ana made a purchase'], [{ props: { item: { id: 'a' } } }]);
    const chat = makeList(document, ['hola'], [el('1', 'hola')]);
    const lists = findLists(document);
    expect(lists.chat).toBe(chat);
    expect(lists.orders).not.toBeNull();
  });

  it('toRawChat keeps only what we need and converts seconds to ms', () => {
    const r = toRawChat(el('9', 'cuando vuelve?', { raw_im_message: { huge: 'x' } }))!;
    expect(r).toMatchObject({ id: '9', userId: 'u9', nickName: 'N9', comment: 'cuando vuelve?', createTime: 1700000000000 });
    expect(r.badgeStrings).toEqual(['常客']);
    expect(JSON.stringify(r)).not.toContain('huge');
  });

  it('flattenStrings skips URLs and is bounded', () => {
    expect(flattenStrings({ a: 'x', b: 'https://img', c: [{ d: 'y' }] })).toEqual(['x', 'y']);
  });
});

describe('feeds (real shapes, 2026-11-28)', () => {
  it('maps an order event with product number and price', async () => {
    const { toRawActivity } = await import('../../src/adapters/tiktok/fiber');
    const r = toRawActivity({ props: { index: 0, item: { id: 'o1', type: 'order_filter', userId: 'u1', nickName: 'Ana', createTime: '1795845816885', productIndex: 6, productTitle: 'Egg Shampoo', productPrice: '$11.29' } } }, 0, 'orders')!;
    expect(r).toMatchObject({ id: 'o1', type: 'order_filter', productIndex: 6, productPrice: '$11.29', createTime: 1795845816885, text: 'Ana made a purchase No.6 $11.29' });
  });
  it('keeps aggregated view counts', async () => {
    const { toRawActivity } = await import('../../src/adapters/tiktok/fiber');
    const r = toRawActivity({ props: { item: { id: 'e1', type: 'open_product_detail_page_filter', nickName: 'Rossy', productIndex: 9, isAggregated: true, aggregatedCount: 3 } } }, 0, 'engagement')!;
    expect(r.aggregatedCount).toBe(3);
    expect(r.text).toBe('Rossy is viewing No.9');
  });
});
