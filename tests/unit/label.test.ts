import { brandPrefix, makeLabeler, shortTitle } from '../../src/core/products/label';

const CATALOG = [
  { no: 1, title: 'Bella All Natural - Colon Cleanse - 400grams' },
  { no: 12, title: '3 Pack - Bella All Natural - Colon Cleanse Piña Flavor - 400grams' },
  { no: 37, title: 'Bella All Natural 3-Pack Probiotic Iced Strawberry Drink Mix – Refreshing Gut Support for a Balanced Routine' },
  { no: 2, title: 'Bella All Natural D3 K2 Drops' },
];

describe('product labels', () => {
  it('finds the shared brand and shortens titles', () => {
    expect(brandPrefix(CATALOG.map((c) => c.title))).toBe('bella all natural');
    expect(shortTitle(CATALOG[2]!.title, 'bella all natural')).toBe('3-Pack Probiotic Iced Strawberry Drink Mix');
  });
  it('labels as "#, name" and falls back to the number', () => {
    const L = makeLabeler(CATALOG);
    expect(L(37)).toBe('#37, 3-Pack Probiotic Iced Strawberry Drink Mix');
    expect(L(1)).toBe('#1, Colon Cleanse - 400grams');
    expect(L(99)).toBe('#99');
    expect(L(99, 'Té Detox Limón 30 sobres')).toBe('#99, Té Detox Limón 30 sobres');
  });
});
