import { chatMood, classifyMood } from '../../src/core/insights/sentiment';
import { moodSuggestions } from '../../src/core/insights/suggestions';
import { productMatcher } from '../../src/core/insights/requests';
import { makeLabeler } from '../../src/core/products/label';
import type { ChatMessage } from '../../src/adapters/types';

const NOW = 1_795_846_700_000;
let n = 0;
const msg = (text: string, ago = 5_000, o: Partial<ChatMessage> = {}): ChatMessage => ({ id: String(n++), platform: 't', userId: 'u' + n, nickname: 'n' + n, text, createdAt: NOW - ago, badges: [], badgeLabels: [], isHost: false, isPreset: false, ...o });
const matcher = productMatcher([{ no: 9, title: 'Gomitas de Colágeno Fresa' }, { no: 37, title: 'Probiotic Iced Strawberry Drink Mix' }]);

describe('classifyMood', () => {
  it.each([
    ['estafadores no compren', 'hostile'],
    ['no me deja comprar, cupón no sirve', 'frustrated'],
    ['no entiendo como se usa', 'confused'],
    ['cuál es el de colágeno?', 'confused'],
    ['ya compré 2!!! 🔥', 'excited'],
    ['lo quiero 😍', 'excited'],
    ['gracias, me funcionó muy bien ❤️', 'positive'],
    ['hola desde Texas', 'neutral'],
  ])('%s → %s', (text, mood) => expect(classifyMood(text)).toBe(mood));
});

describe('chatMood', () => {
  it('counts real comments only and finds what each mood is about', () => {
    const r = chatMood(
      [
        msg('no me deja comprar', 4_000),
        msg('el cupon no sirve', 3_000),
        msg('no puedo pagar, error', 2_000),
        msg('lo quiero 😍'),
        msg('Quiero ganar!', 1_000), msg('quiero ganar', 1_000), msg('QUIERO GANAR', 1_000),
        msg('Las mejores ofertas', 1_000, { isPreset: true }),
        msg('gracias a todos', 1_000, { isHost: true }),
      ],
      NOW,
      matcher,
    );
    expect(r.total).toBe(4);
    expect(r.counts.frustrated).toBe(3);
    expect(r.drivers.frustrated).toMatchObject({ topic: 'checkout', lastAt: NOW - 2_000 });
    expect(r.score).toBeLessThan(0);
  });
  it('compares with the previous window', () => {
    const r = chatMood([msg('me encanta 😍', 200_000), msg('gracias ❤️', 250_000), msg('estafa', 5_000), msg('no sirve', 4_000)], NOW, matcher);
    expect(r.prevScore).toBe(1);
    expect(r.score).toBeLessThan(0);
  });
});

describe('moodSuggestions', () => {
  const ctx = { now: NOW, done: {}, pinnedNo: 9, label: makeLabeler([{ no: 9, title: 'Gomitas de Colágeno Fresa' }]) };
  it('turns checkout frustration into an explain-the-coupon suggestion that lasts 15s', () => {
    const r = chatMood([msg('no me deja comprar', 4_000), msg('el cupon no sirve', 3_000)], NOW, matcher);
    const [s] = moodSuggestions(r, ctx);
    expect(s!.title).toMatch(/apply the coupon/);
    expect(s!.expiresAt).toBe(NOW - 3_000 + 15_000);
    expect(moodSuggestions(r, { ...ctx, now: NOW + 12_001 })).toHaveLength(0);
  });
  it('pushes urgency on the product people are excited about', () => {
    const r = chatMood([msg('quiero las gomitas 😍'), msg('ya compré las gomitas!!!'), msg('las gomitas 🔥🔥', 1_000)], NOW, matcher);
    expect(moodSuggestions(r, ctx).map((s) => s.title)[0]).toMatch(/Excitement is peaking on #9, Gomitas de Colágeno Fresa/);
  });
  it('Done hides a suggestion until a new triggering comment', () => {
    const r = chatMood([msg('no me deja comprar', 4_000), msg('el cupon no sirve', 3_000)], NOW, matcher);
    const id = moodSuggestions(r, ctx)[0]!.id;
    expect(moodSuggestions(r, { ...ctx, done: { [id]: { at: NOW - 1_000 } } })).toHaveLength(0);
  });
  it('adds the cart nudge as a sales suggestion', () => {
    const r = chatMood([], NOW, matcher);
    const [s] = moodSuggestions(r, { ...ctx, cartHolders: { count: 3, lastAt: NOW - 2_000, flashEndsInSec: 75 } });
    expect(s).toMatchObject({ mood: 'sales', meta: 'Flash sale ends in 1:15' });
  });
});
