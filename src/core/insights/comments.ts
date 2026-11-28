// Comment log: separates real comments from repeated ones (giveaway entries, presets, copy-paste, spam, emoji-only).
// Pure and unit-tested. The intent tagger can later refine "real" further.

import type { ChatMessage } from '../../adapters/types';
import { MIN } from './basic';

export type RepeatReason = 'giveaway' | 'preset' | 'spam' | 'emoji';

export interface RepeatGroup {
  key: string;
  reason: RepeatReason;
  sample: string;
  /** Messages in the window. */
  count: number;
  /** Distinct viewers. */
  users: number;
  lastAt: number;
}

export interface CommentSplit {
  /** Newest first. */
  real: ChatMessage[];
  /** Most active first. */
  repeated: RepeatGroup[];
  repeatedCount: number;
}

/** Normalized text for duplicate detection: lowercase, no accents, punctuation or emoji, letter runs collapsed. */
export function commentKey(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/@\S+/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/(\p{L})\1{2,}/gu, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Splits recent comments. A text counts as repeated when `minUsers` or more viewers posted it
 * (typical giveaway entry or copy-paste), it is a one-tap preset, it has no words (emoji only),
 * or the same viewer posted it `spamRepeats` or more times.
 */
export function splitComments(
  messages: ChatMessage[],
  now = Date.now(),
  { windowMs = 10 * MIN, minUsers = 3, spamRepeats = 3, realLimit = 100 } = {},
): CommentSplit {
  const recent = messages.filter((m) => !m.isHost && now - m.createdAt <= windowMs);
  const byKey = new Map<string, { msgs: ChatMessage[]; users: Set<string>; perUser: Map<string, number> }>();
  const keyOf = new Map<string, string>();
  for (const m of recent) {
    const k = commentKey(m.text);
    keyOf.set(m.id, k);
    let g = byKey.get(k);
    if (!g) byKey.set(k, (g = { msgs: [], users: new Set(), perUser: new Map() }));
    g.msgs.push(m);
    g.users.add(m.userId);
    g.perUser.set(m.userId, (g.perUser.get(m.userId) ?? 0) + 1);
  }

  const reasonFor = (k: string, m: ChatMessage): RepeatReason | null => {
    const g = byKey.get(k)!;
    if (m.isPreset) return 'preset';
    if (!k) return 'emoji';
    if (g.users.size >= minUsers) return 'giveaway';
    if ((g.perUser.get(m.userId) ?? 0) >= spamRepeats) return 'spam';
    return null;
  };

  const real: ChatMessage[] = [];
  const groups = new Map<string, RepeatGroup>();
  let repeatedCount = 0;
  for (const m of recent) {
    const k = keyOf.get(m.id)!;
    const reason = reasonFor(k, m);
    if (!reason) {
      real.push(m);
      continue;
    }
    repeatedCount++;
    const gk = reason === 'emoji' ? 'emoji' : reason + ':' + k;
    let g = groups.get(gk);
    if (!g) groups.set(gk, (g = { key: gk, reason, sample: reason === 'emoji' ? 'Emoji only' : m.text.trim(), count: 0, users: 0, lastAt: 0 }));
    g.count++;
    g.lastAt = Math.max(g.lastAt, m.createdAt);
  }
  for (const g of groups.values()) {
    const src = g.reason === 'emoji' ? recent.filter((m) => !keyOf.get(m.id)) : byKey.get(g.key.slice(g.key.indexOf(':') + 1))?.msgs ?? [];
    g.users = new Set(src.map((m) => m.userId)).size;
  }
  return {
    real: real.reverse().slice(0, realLimit),
    repeated: [...groups.values()].sort((a, b) => b.count - a.count || b.lastAt - a.lastAt),
    repeatedCount,
  };
}
