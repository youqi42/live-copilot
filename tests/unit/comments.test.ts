import { commentKey, splitComments } from '../../src/core/insights/comments';
import type { ChatMessage } from '../../src/adapters/types';

const NOW = 1_795_846_700_000;
let n = 0;
const msg = (userId: string, text: string, o: Partial<ChatMessage> = {}): ChatMessage => ({ id: String(n++), platform: 't', userId, nickname: userId, text, createdAt: NOW - 30_000 + n, badges: [], badgeLabels: [], isHost: false, isPreset: false, ...o });

describe('comment log split', () => {
  it('normalizes giveaway variants to one key', () => {
    expect(commentKey('Quiero GANAR!!! 🎁')).toBe(commentKey('quiero ganaaaar'));
    expect(commentKey('🤣🤣🤣')).toBe('');
  });
  it('keeps real comments and groups giveaway entries, presets, spam and emoji', () => {
    const s = splitComments([
      msg('a', 'quiero ganar'),
      msg('b', 'Quiero ganar!!'),
      msg('c', 'quiero ganar 🎁'),
      msg('d', 'como se toma el colageno?'),
      msg('e', 'Las mejores ofertas', { isPreset: true }),
      msg('f', 'hola'),
      msg('f', 'hola'),
      msg('f', 'hola'),
      msg('g', '😍😍'),
      msg('h', 'ya compre el No.9'),
      msg('host', 'gracias a todos', { isHost: true }),
    ], NOW);
    expect(s.real.map((m) => m.text)).toEqual(['ya compre el No.9', 'como se toma el colageno?']);
    expect(s.repeated.map((g) => [g.reason, g.count, g.users]).sort()).toEqual([
      ['emoji', 1, 1],
      ['giveaway', 3, 3],
      ['preset', 1, 1],
      ['spam', 3, 1],
    ]);
    expect(s.repeated[0]!.count).toBe(3);
    expect(s.repeatedCount).toBe(8);
  });
  it('drops comments older than the window', () => {
    expect(splitComments([msg('a', 'viejo', { createdAt: NOW - 11 * 60_000 })], NOW).real).toHaveLength(0);
  });
});
