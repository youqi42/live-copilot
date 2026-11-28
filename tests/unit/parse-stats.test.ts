import { parseDuration, parseNumber, parseStats } from '../../src/adapters/tiktok/parse-stats';

describe('parseNumber', () => {
  it.each([
    ['$1,234.56', 1234.56],
    ['1.2K', 1200],
    ['3.4M', 3_400_000],
    ['87', 87],
  ])('%s', (s, n) => expect(parseNumber(s)).toBeCloseTo(n));
  it('percent', () => expect(parseNumber('6.4%')).toBeCloseTo(0.064));
});

describe('parseDuration', () => {
  it.each([
    ['1m 12s', 72],
    ['45s', 45],
    ['02:15', 135],
    ['1h 2m 3s', 3723],
  ])('%s', (s, n) => expect(parseDuration(s)).toBe(n));
});

describe('parseStats', () => {
  const text = [
    'Attributed GMV', '$1,234.56', 'Attributed items sold', '87', 'Current viewers', '412',
    'Avg. viewing duration', '1m 12s', 'Product clicks', '1.2K', 'Tap-through rate', '6.4%',
  ].join('\n');
  it('reads every label by text', () => {
    const s = parseStats(text, 'Suggestion: Pin product No. 1 to increase sales!', 5);
    expect(s).toMatchObject({ at: 5, gmv: 1234.56, itemsSold: 87, viewers: 412, avgViewSec: 72, productClicks: 1200, platformSuggestion: 'Pin product No. 1 to increase sales!' });
    expect(s.tapThroughRate).toBeCloseTo(0.064);
  });
  it('handles value on the same line', () => {
    expect(parseStats('Current viewers: 1,050', null).viewers).toBe(1050);
  });
  it('leaves missing values undefined', () => {
    const s = parseStats('Current viewers\n10', null);
    expect(s.gmv).toBeUndefined();
  });
});
