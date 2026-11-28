import { parseProduct } from '../../src/adapters/tiktok/parse-products';

describe('parseProduct', () => {
  it('reads a pinned low-stock card with a running flash sale', () => {
    const p = parseProduct({
      key: 'p0', hasUnpin: true,
      text: '1\nGomitas de Colágeno Fresa\nLow stock: 12\nFlash sale Round 2 Ends in 04:31\nClicks 320\nAdded to cart 41\nItems sold 87\nUnpin',
    });
    expect(p).toMatchObject({ index: 1, title: 'Gomitas de Colágeno Fresa', pinned: true, stock: 12, lowStock: true, clicks: 320, addedToCart: 41, sold: 87 });
    expect(p.flashSale).toEqual({ status: 'running', endsInSec: 271, round: 2 });
  });
  it('reads an unpinned card with an ended flash sale', () => {
    const p = parseProduct({ key: 'p1', hasUnpin: false, text: '2\nTé Detox Limón 30 sobres\nIn stock: 540\nFlash sale has ended\nPin' });
    expect(p).toMatchObject({ index: 2, pinned: false, stock: 540, lowStock: false });
    expect(p.flashSale?.status).toBe('ended');
  });
});

describe('products from app state (real shapes, 2026-11-28)', () => {
  const now = 1_795_846_700_000;
  it('uses React data, learned No., flash quantity and card stats', () => {
    const p = parseProduct(
      {
        key: 'P1:pinned',
        hasUnpin: true,
        text: '3 Pack Collagen Iced Coffee - 500g\nEnds in 03:04\nEnd\n+2\nFrom $47.50\n$165.00\nQuantity: 6/10\nUnpin\nClicks\n3.7K\n|\nAdded to cart\n237\n|\nAttr. items sold\n198\nPinned',
        data: { productId: 'P1', title: '3 Pack Collagen Iced Coffee - 500g', price: '$47.50', originalPrice: '$165.00', stock: 6, pinned: true, flashSale: { status: 2, beginTime: now - 60_000, endTime: now + 184_000, price: '$50.00' } },
      },
      new Map([['3 Pack Collagen Iced Coffee - 500g', 1]]),
      now,
    );
    expect(p).toMatchObject({ id: 'P1', index: 1, pinned: true, stock: 6, lowStock: true, clicks: 3700, addedToCart: 237, sold: 198, price: '$50.00' });
    expect(p.flashSale).toMatchObject({ status: 'running', endsInSec: 184, quantityLeft: 6, quantityTotal: 10 });
  });
  it('treats "--" stats as unknown and K stock as a number', () => {
    const p = parseProduct({ key: 'x', hasUnpin: false, text: 'Colon Cleanse\nIn stock: 62.8K\nPin\nClicks\n--\n|\nAdded to cart\n--' });
    expect(p.stock).toBe(62800);
    expect(p.clicks).toBeUndefined();
  });
});
