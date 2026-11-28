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

export interface BadgeDetails {
  badges: BuyerBadge[];
  cartProductNos?: number[];
  cartMoreCount?: number;
  purchaseCount?: number;
  isFollower?: boolean;
}

/**
 * Structured badges, verified 2026-11-28:
 *   {type:1, text:'购物车中的商品', tooltipText:'购物车中的商品：9, 75, 11 号和其他 2 件商品已在你的商品列表中'}
 *   {type:3, text:'常客', tooltipText:'已购买 2 次'}
 *   {type:2, text:'直播客户', tooltipText:'购买过你的商品。'}
 *   {type:5, text:'粉丝', tooltipText:'已关注 445 天'}
 */
export function badgeDetails(raw: RawChatMessage): BadgeDetails {
  const out: BadgeDetails = { badges: badgesFrom(raw.badgeStrings) };
  for (const b of raw.badges ?? []) {
    const t = TIKTOK.badgeTypes;
    if (b.type === t.in_cart || (TIKTOK.badgeLabels.in_cart as readonly string[]).includes(b.text)) {
      if (!out.badges.includes('in_cart')) out.badges.push('in_cart');
      const tip = b.tooltip ?? '';
      const nums = tip.split(/[号號]/)[0]!.replace(/^[^：:]*[：:]/, '').match(/\d+/g);
      if (nums) out.cartProductNos = nums.map(Number);
      const more = /其他\s*(\d+)\s*件/.exec(tip) ?? /and (\d+) (?:other|more)/i.exec(tip);
      if (more) out.cartMoreCount = Number(more[1]);
    } else if (b.type === t.regular || (TIKTOK.badgeLabels.regular as readonly string[]).includes(b.text)) {
      if (!out.badges.includes('regular')) out.badges.push('regular');
      const n = /(\d+)\s*次/.exec(b.tooltip ?? '') ?? /(\d+)\s*times?/i.exec(b.tooltip ?? '');
      if (n) out.purchaseCount = Number(n[1]);
    } else if (b.type === t.bought_this_live) {
      if (!out.badges.includes('bought_this_live')) out.badges.push('bought_this_live');
    } else if (b.type === t.follower || b.text === '粉丝') {
      out.isFollower = true;
    }
  }
  return out;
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
  const bd = badgeDetails(raw);
  return {
    id: raw.id,
    platform: TIKTOK.platformId,
    userId: raw.userId,
    username: raw.username,
    nickname: raw.nickName,
    text: raw.comment,
    createdAt: raw.createTime || Date.now(),
    badges: bd.badges,
    badgeLabels: raw.badgeStrings,
    isHost,
    isPreset: !isHost && presets.isPreset(raw),
    replyToUsername: isHost ? parseReplyTarget(raw.comment) : undefined,
    cartProductNos: bd.cartProductNos,
    cartMoreCount: bd.cartMoreCount,
    purchaseCount: bd.purchaseCount,
    isFollower: bd.isFollower,
  };
}
