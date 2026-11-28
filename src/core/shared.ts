// Types shared by every module (Say next, moderation, speech/captions, reports).
// Keep these stable: other modules depend on them.

/** Hints a module can use to match an item to what the host says or does. */
export interface Cues {
  /** Product ids (Product.id) the item is about. */
  productIds: string[];
  /** Lowercase content words, accents removed. */
  keywords: string[];
  /** Viewer nicknames the host may read out. */
  userNames: string[];
}

export type DoneBy = 'host_tap' | 'producer' | 'heard' | 'host_reply';

/** Why and when an item (Say next line, question cluster, buyer call-out) was marked done. */
export interface DoneRecord {
  at: number;
  by: DoneBy;
  evidence?: { segmentId: string; quote: string; confidence: number };
}

/** Item ids: 'q:<questionKey>' for question clusters, 'nudge:<productId>' for cart nudges, 'buyer:<userId>' for call-outs. */
export type ItemId = string;

/** One per-product stats sample, kept for the whole session. */
export interface ProductSample {
  at: number;
  productId: string;
  productNo?: number;
  clicks?: number;
  addedToCart?: number;
  sold?: number;
  stock?: number;
}
