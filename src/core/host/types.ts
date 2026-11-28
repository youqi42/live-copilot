// Host module (teleprompter) — STUB. Structure only; nothing is built yet.
import type { Product } from '../../adapters/types';

/** What the host is selling right now. */
export interface PinnedContext {
  product: Product | null;
  /** Top buyer questions from the Insights module, so a next line can answer them. */
  openQuestions: { intent: string; count: number; sample: string }[];
  flashSaleEndsInSec?: number;
  stock?: number;
}

/** Per-brand selling-point database entry. */
export interface SellingPoint {
  productId: string;
  claims: string[];
  objections: { objection: string; answer: string }[];
  urgencyLines: string[];
  language: 'es' | 'en' | string;
}

export interface NextLine {
  text: string;
  reason: 'pinned_product' | 'answer_question' | 'urgency' | 'social_proof';
}
