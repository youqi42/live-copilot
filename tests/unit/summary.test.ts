import { buildSummary, summaryText, withWriter } from '../../src/core/reports/summary';
import type { ActivityEvent, ChatMessage, Product } from '../../src/adapters/types';

const T = 1_795_846_700_000;
const FROM = T - 5 * 60_000;
let n = 0;
const msg = (text: string, ago = 60_000, o: Partial<ChatMessage> = {}): ChatMessage => ({ id: String(n++), platform: 't', userId: 'u' + n, nickname: 'Nick' + n, text, createdAt: T - ago, badges: [], badgeLabels: [], isHost: false, isPreset: false, ...o });
const buy = (no: number, ago: number): ActivityEvent => ({ id: 'o' + n++, kind: 'purchase', text: '', createdAt: T - ago, productNo: no, productTitle: 'P' + no, amount: 20 });
const products: Product[] = [{ id: 'p9', title: 'Gomitas de Colágeno Fresa', index: 9, pinned: true, lowStock: true, stock: 4 }];

describe('5-minute summary', () => {
  const r = buildSummary(
    {
      messages: [
        msg('no me deja comprar', 50_000),
        msg('el cupon no sirve', 40_000),
        msg('cuanto cuesta el 9?', 30_000),
        msg('quiero las gomitas', 20_000),
        msg('me encantaron las gomitas, ya las compré otra vez!', 10_000, { badges: ['regular'] }),
        msg('quiero ganar', 5_000), msg('quiero ganar', 5_000), msg('quiero ganar', 5_000),
        msg('viejo', 6 * 60_000),
      ],
      activity: [buy(9, 100_000), buy(9, 90_000), buy(2, 80_000), buy(9, 7 * 60_000)],
      products,
      stats: null,
      statsHistory: [
        { at: FROM - 5_000, gmv: 1000, viewers: 500, itemsSold: 10 },
        { at: T - 120_000, gmv: 1040, viewers: 520 },
        { at: T, gmv: 1060, viewers: 440, itemsSold: 13 },
      ],
    },
    FROM,
    T,
  );
  it('covers sales for the window only', () => {
    expect(r.sales).toMatchObject({ gmvDelta: 60, itemsDelta: 3, orders: 3, viewers: 440, viewersPeak: 520 });
    expect(r.sales.topProducts[0]).toEqual({ no: 9, title: 'P9', orders: 2 });
  });
  it('lists requests, mood, questions, comments to read and flags', () => {
    expect(r.requests[0]).toMatchObject({ productNo: 9, viewers: 2 });
    expect(r.requests.some((q) => q.label === "Can't buy / coupon")).toBe(true);
    expect(r.readOnAir[0]).toMatchObject({ buyer: true });
    expect(r.flags).toEqual(expect.arrayContaining(["2 viewers can't buy or the coupon fails", 'Viewers down 12%', 'Pinned #9, Gomitas de Colágeno Fresa low stock: 4 left']));
    expect(r.bullets).toHaveLength(3);
    expect(r.bullets[1]).toMatch(/^Most asked: #9, Gomitas de Colágeno Fresa/);
  });
  it('formats text for Slack, Lark or WhatsApp', () => {
    expect(summaryText(r)).toMatch(/^\*LIVE summary \d\d:\d\d–\d\d:\d\d\*\n• Sales \+\$60 GMV, 3 orders/);
    expect(r.text).toContain('*Moderation* read-only (no mutes)');
  });
  it('uses an LLM writer when available and falls back to the template on failure', async () => {
    const llm = await withWriter(r, { bullets: async () => ['A', 'B', 'C'] });
    expect(llm).toMatchObject({ bullets: ['A', 'B', 'C'], bulletsBy: 'llm' });
    expect(llm.text).toContain('• A');
    const failed = await withWriter(r, { bullets: async () => { throw new Error('offline'); } });
    expect(failed.bulletsBy).toBe('template');
  });
});
