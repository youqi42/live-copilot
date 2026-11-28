import { buildCatalog, isProductAsk, productMatcher, requestType, viewerRequests as productRequests, REQUEST_TTL_MS } from '../../src/core/insights/requests';
import type { ActivityEvent, ChatMessage } from '../../src/adapters/types';

const NOW = 1_795_846_700_000;
const CATALOG = [
  { no: 1, title: 'Bella All Natural - Colon Cleanse - 400grams' },
  { no: 12, title: '3 Pack - Bella All Natural - Colon Cleanse Piña Flavor - 400grams' },
  { no: 37, title: 'Bella All Natural 3-Pack Probiotic Iced Strawberry Drink Mix – Refreshing Gut Support' },
  { no: 9, title: 'Gomitas de Colágeno Fresa' },
  { no: 2, title: 'Bella All Natural D3 K2 Drops' },
];
let n = 0;
const msg = (userId: string, text: string, ago = 5_000, o: Partial<ChatMessage> = {}): ChatMessage => ({ id: String(n++), platform: 't', userId, nickname: userId, text, createdAt: NOW - ago, badges: [], badgeLabels: [], isHost: false, isPreset: false, ...o });
const req = (no: number, nick: string, ago: number, count = 1): ActivityEvent => ({ id: Math.random().toString(36), kind: 'request', text: '', nickname: nick, productNo: no, productTitle: 'P' + no, createdAt: NOW - ago, count });

describe('product matcher', () => {
  const m = productMatcher(CATALOG);
  it('reads explicit product numbers', () => {
    expect(m.match('cuanto cuesta el 37?')).toBe(37);
    expect(m.match('No.12 tiene stock?')).toBe(12);
    expect(m.match('#2 precio')).toBe(2);
    expect(m.match('el 99?')).toBeNull();
  });
  it('matches title words across Spanish and English, preferring distinctive words', () => {
    expect(m.match('tienen el de piña?')).toBe(12);
    expect(m.match('el probiotico de fresa cuanto cuesta')).toBe(37);
    expect(m.match('quiero las gomitas')).toBe(9);
    expect(m.match('las gotas d3?')).toBeNull();
    expect(m.match('hola a todas')).toBeNull();
  });
  it('does not guess when a word fits several products equally', () => {
    expect(m.match('el colon cleanse sirve?')).toBeNull();
  });
  it('only counts questions and requests', () => {
    expect(isProductAsk('quiero el 37')).toBe(true);
    expect(isProductAsk('me encanta la fresa')).toBe(false);
  });
});

describe('product requests', () => {
  it('groups chat asks per product by distinct viewer, with Ask to show as an extra signal', () => {
    const r = productRequests(
      [req(37, 'Tap', 20_000, 2), req(12, 'Old', REQUEST_TTL_MS + 1)],
      NOW,
      {},
      [msg('a', 'el 37 cuanto cuesta?'), msg('b', 'quiero el probiotico de fresa', 3_000), msg('a', 'el 37??', 2_000), msg('c', 'hay piña?', 1_000), msg('d', 'me encanta la fresa')],
      CATALOG,
    );
    expect(r.map((x) => [x.id, x.chatAsks, x.askToShow])).toEqual([['req:p:37', 2, 2], ['req:p:12', 1, 0]]);
    expect(r[0]!.types.sort()).toEqual(['price', 'product', 'show']);
    expect(r[0]!.samples[0]).toBe('el 37??');
    expect(r[0]!.expiresAt).toBe(NOW - 2_000 + REQUEST_TTL_MS);
  });
  it('expires 2 min after the latest ask; Done hides earlier asks until someone asks again', () => {
    const chat = [msg('a', 'quiero el 9', 20_000)];
    expect(productRequests([], NOW + REQUEST_TTL_MS, {}, chat, CATALOG)).toHaveLength(0);
    expect(productRequests([], NOW, { 'req:p:9': { at: NOW - 5_000 } }, chat, CATALOG)).toHaveLength(0);
    expect(productRequests([], NOW, { 'req:p:9': { at: NOW - 5_000 } }, [...chat, msg('b', 'quiero las gomitas', 1_000)], CATALOG)[0]!.chatAsks).toBe(1);
  });
  it('builds the catalog from products and activity titles', () => {
    expect(buildCatalog([{ id: 'p', title: 'A', index: 1, pinned: false, lowStock: false }], [{ id: 'e', kind: 'purchase', text: '', createdAt: 0, productNo: 5, productTitle: 'B' }])).toEqual([
      { no: 1, title: 'A' },
      { no: 5, title: 'B' },
    ]);
  });
});

describe('other request types', () => {
  it('detects request types from chat', () => {
    expect(requestType('no me deja comprar, cupón no sirve')).toBe('checkout');
    expect(requestType('cuando vuelve el de fresa')).toBe('restock');
    expect(requestType('cuando llega mi pedido?')).toBe('shipping');
    expect(requestType('como se toma? antes o despues de comer')).toBe('howto');
    expect(requestType('hay descuento?')).toBe('price');
    expect(requestType('cuando es el sorteo')).toBe('giveaway');
    expect(requestType('saludame desde Texas')).toBe('shoutout');
    expect(requestType('me encanta')).toBeNull();
  });
  it('groups non-product requests by type and lists product ones first', () => {
    const r = productRequests([], NOW, {}, [msg('a', 'saludame!'), msg('b', 'saludos para Monterrey'), msg('c', 'cuando llega mi pedido'), msg('d', 'quiero el 9')], CATALOG);
    expect(r.map((x) => [x.id, x.chatAsks])).toEqual([['req:p:9', 1], ['req:shoutout', 2], ['req:shipping', 1]]);
  });
});
