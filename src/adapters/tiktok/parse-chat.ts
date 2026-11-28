// Worker-side: raw TikTok chat -> ChatMessage. Pure, unit-tested.

import type { BuyerBadge, ChatMessage } from '../types';
import type { RawChatMessage } from '../../shared/protocol';
import { TIKTOK } from './selectors';

const BADGE_ENTRIES = Object.entries(TIKTOK.badgeLabels) as [BuyerBadge, readonly string[]][];

export function badgesFrom(strings: string[]): BuyerBadge[] {
  const out = new Set<BuyerBadge>();
  for (const s of strings) {
    for (const [badge, labels] of BADGE_ENTRIES) {
      if (labels.some((l) => s.toLowerCase() === l.toLowerCase())) out.add(badge);
    }
  }
  return [...out];
}

export function isHostMessage(raw: RawChatMessage, hostUserId?: string): boolean {
  if (raw.hostHint) return true;
  if (hostUserId && raw.userId === hostUserId) return true;
  return raw.badgeStrings.some((s) => (TIKTOK.hostLabels as readonly string[]).includes(s));
}

export function parseReplyTarget(text: string): string | undefined {
  const m = /^\s*@([\w.\-]+)/u.exec(text);
  return m?.[1];
}

export interface PresetDetector {
  isPreset(raw: RawChatMessage): boolean;
}

/**
 * One-tap preset comments: known strings, plus any exact text sent by
 * >= `minUsers` distinct users within `windowMs` (learned during the LIVE).
 */
export function createPresetDetector(known: readonly string[] = TIKTOK.presetComments, minUsers = 6, windowMs = 120_000): PresetDetector {
  const knownSet = new Set(known.map(norm));
  const seen = new Map<string, Map<string, number>>(); // text -> userId -> lastAt
  const learned = new Set<string>();
  return {
    isPreset(raw) {
      const t = norm(raw.comment);
      if (!t) return false;
      if (knownSet.has(t) || learned.has(t)) return true;
      let users = seen.get(t);
      if (!users) {
        users = new Map();
        seen.set(t, users);
        if (seen.size > 5000) seen.delete(seen.keys().next().value as string);
      }
      users.set(raw.userId, raw.createTime);
      for (const [u, at] of users) if (raw.createTime - at > windowMs) users.delete(u);
      // Short generic texts only; a real question repeated by many people is not a preset.
      if (users.size >= minUsers && t.length > 12 && !t.includes('?')) {
        learned.add(t);
        return true;
      }
      return false;
    },
  };
}

function norm(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function toChatMessage(raw: RawChatMessage, presets: PresetDetector, hostUserId?: string): ChatMessage {
  const isHost = isHostMessage(raw, hostUserId);
  return {
    id: raw.id,
    platform: TIKTOK.platformId,
    userId: raw.userId,
    username: raw.username,
    nickname: raw.nickName,
    text: raw.comment,
    createdAt: raw.createTime || Date.now(),
    badges: badgesFrom(raw.badgeStrings),
    badgeLabels: raw.badgeStrings,
    isHost,
    isPreset: !isHost && presets.isPreset(raw),
    replyToUsername: isHost ? parseReplyTarget(raw.comment) : undefined,
  };
}
