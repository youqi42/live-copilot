// Platform-neutral types. Core code and the side panel only ever see these.

export type BuyerBadge = 'in_cart' | 'regular' | 'bought_this_live';

export interface ChatMessage {
  id: string;
  platform: string;
  userId: string;
  username?: string;
  /** Display only. Rules never match on nicknames. */
  nickname: string;
  text: string;
  /** ms since epoch */
  createdAt: number;
  badges: BuyerBadge[];
  /** Raw badge labels as the platform sent them (for debugging new badge types). */
  badgeLabels: string[];
  /** Message written by the host account. Used to clear answered questions. */
  isHost: boolean;
  /** One-tap preset comment. Treated as noise. */
  isPreset: boolean;
  /** "@user" target parsed from a host reply. */
  replyToUsername?: string;
}

export interface ActivityEvent {
  id: string;
  kind: 'purchase' | 'follow' | 'gift' | 'join' | 'share' | 'like' | 'other';
  userId?: string;
  nickname?: string;
  text: string;
  createdAt: number;
}

export interface LiveStats {
  at: number;
  gmv?: number;
  itemsSold?: number;
  viewers?: number;
  avgViewSec?: number;
  productClicks?: number;
  /** 0..1 */
  tapThroughRate?: number;
  platformSuggestion?: string;
}

export interface Product {
  id: string;
  index?: number;
  title: string;
  pinned: boolean;
  stock?: number;
  lowStock: boolean;
  flashSale?: { round?: number; status: 'running' | 'ready' | 'ended'; endsInSec?: number };
  clicks?: number;
  addedToCart?: number;
  sold?: number;
}

export interface ModeratedAccount {
  userId: string;
  nickname?: string;
  username?: string;
  at?: number;
}

export interface ActionContext {
  reason: string;
  ruleId?: string;
  mode: 'auto' | 'manual';
}

export type ActionFailure =
  | 'disabled'
  | 'rate_limited'
  | 'auth'
  | 'missing_context'
  | 'endpoint_changed'
  | 'network'
  | 'not_implemented'
  | 'unknown';

export type ActionResult = { ok: true; raw?: unknown } | { ok: false; reason: ActionFailure; raw?: unknown };

export type KeywordResult = ActionResult | { ok: true; alreadyCovered: true; raw?: unknown };

export interface HealthCheck {
  name: string;
  ok: boolean;
  detail?: string;
  at: number;
}

export interface AdapterHealth {
  checks: HealthCheck[];
}

export interface AdapterCapabilities {
  mute: boolean;
  unmute: boolean;
  block: boolean;
  keywordFilter: boolean;
  mutedList: boolean;
  blockedList: boolean;
  products: boolean;
  stats: boolean;
}

export type AdapterEvent =
  | { type: 'messages'; messages: ChatMessage[] }
  | { type: 'activity'; events: ActivityEvent[] }
  | { type: 'stats'; stats: LiveStats }
  | { type: 'products'; products: Product[] }
  | { type: 'health'; health: AdapterHealth }
  | { type: 'reattached'; reason: string }
  | { type: 'room'; roomId: string | null };

export type Unsubscribe = () => void;

export interface PlatformAdapter {
  readonly id: string;
  readonly capabilities: AdapterCapabilities;

  getMessages(sinceId?: string): ChatMessage[];
  getStats(): LiveStats | null;
  getProducts(): Product[];
  getActivity(): ActivityEvent[];

  mute(userId: string, ctx: ActionContext): Promise<ActionResult>;
  unmute(userId: string, ctx: ActionContext): Promise<ActionResult>;
  addKeyword(word: string): Promise<KeywordResult>;
  /** Manual, confirmed only. Never called by automation. */
  block?(userId: string, ctx: ActionContext): Promise<ActionResult>;

  getMutedList(): Promise<ModeratedAccount[]>;
  getBlockedList(): Promise<ModeratedAccount[]>;
  getKeywordList(): Promise<string[]>;

  health(): AdapterHealth;
  onEvent(cb: (e: AdapterEvent) => void): Unsubscribe;
}
