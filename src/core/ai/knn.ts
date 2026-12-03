// Nearest-example classifier over sentence embeddings. Pure: the embedder is passed in.
// Score per label = mean cosine of its k closest examples. Keyword hits get a small bonus,
// which fixes most of the model's near-ties (tuned on held-out Spanish LIVE comments).

export type Vec = ArrayLike<number>;

export interface LabeledIndex<L extends string> {
  labels: L[];
  rows: { label: L; v: Vec }[];
}

export function buildIndex<L extends string>(examples: Record<L, string[]>, vectors: Vec[]): LabeledIndex<L> {
  const labels = Object.keys(examples) as L[];
  const rows: { label: L; v: Vec }[] = [];
  let i = 0;
  for (const l of labels) for (const _ of examples[l]) rows.push({ label: l, v: vectors[i++]! });
  if (i !== vectors.length) throw new Error(`expected ${i} vectors, got ${vectors.length}`);
  return { labels, rows };
}

export function dot(a: Vec, b: Vec): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!;
  return s;
}

export const KEYWORD_BONUS = 0.02;

export function knnScores<L extends string>(idx: LabeledIndex<L>, v: Vec, k = 3, bonusFor?: L | null): [L, number][] {
  const by = new Map<L, number[]>();
  for (const r of idx.rows) (by.get(r.label) ?? by.set(r.label, []).get(r.label)!).push(dot(v, r.v));
  const out: [L, number][] = [];
  for (const [l, sims] of by) {
    sims.sort((a, b) => b - a);
    const top = sims.slice(0, k);
    out.push([l, top.reduce((s, x) => s + x, 0) / top.length + (l === bonusFor ? KEYWORD_BONUS : 0)]);
  }
  return out.sort((a, b) => b[1] - a[1]);
}

/** Best label and its margin over the runner-up. */
export function classify<L extends string>(idx: LabeledIndex<L>, v: Vec, bonusFor?: L | null, k = 3): { label: L; conf: number } {
  const s = knnScores(idx, v, k, bonusFor);
  return { label: s[0]![0], conf: Math.max(0, s[0]![1] - (s[1]?.[1] ?? 0)) };
}
