import type { NextLine, PinnedContext, SellingPoint } from './types';

/** Teleprompter engine — STUB. Returns nothing until the Host module is built. */
export interface HostEngine {
  nextLines(ctx: PinnedContext, points: SellingPoint[]): NextLine[];
}

export const hostEngineStub: HostEngine = {
  nextLines: () => [],
};
