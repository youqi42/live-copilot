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
