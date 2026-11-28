// Product labels shown everywhere a product number appears: "#37, Probiotic Iced Strawberry Drink Mix".

export interface Labeler {
  /** "#37, Name" (or "#37" when the name is unknown). */
  (no: number | undefined | null, fallbackTitle?: string): string;
  /** Short name only, without the number. */
  nameOf(no: number | undefined | null, fallbackTitle?: string): string | undefined;
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

/** Drops a leading brand that most titles share ("Bella All Natural - ") and anything after a long dash or bar. */
export function shortTitle(title: string, brandPrefix = '', max = 44): string {
  let t = title.trim();
  if (brandPrefix && norm(t).startsWith(brandPrefix)) t = t.slice(brandPrefix.length).replace(/^[\s\-–—:|]+/, '');
  t = t.split(/\s[–—|]\s/)[0]!.trim();
  if (t.length > max) t = t.slice(0, max - 1).replace(/\s+\S*$/, '') + '…';
  return t || title.trim();
}

/** Longest word prefix shared by at least half of the titles (at least 2 titles, 2+ words). */
export function brandPrefix(titles: string[]): string {
  if (titles.length < 2) return '';
  const counts = new Map<string, number>();
  for (const t of titles) {
    const words = norm(t).split(' ');
    for (let i = 2; i <= Math.min(4, words.length - 1); i++) {
      const p = words.slice(0, i).join(' ');
      counts.set(p, (counts.get(p) ?? 0) + 1);
    }
  }
  let best = '';
  for (const [p, c] of counts) if (c >= Math.max(2, titles.length / 2) && p.length > best.length) best = p;
  return best;
}

export function makeLabeler(catalog: { no: number; title: string }[]): Labeler {
  const byNo = new Map(catalog.map((c) => [c.no, c.title]));
  const brand = brandPrefix(catalog.map((c) => c.title));
  const name = (no: number | undefined | null, fallbackTitle?: string) => {
    if (no == null) return fallbackTitle ? shortTitle(fallbackTitle, brand) : undefined;
    const t = byNo.get(no) ?? fallbackTitle;
    return t ? shortTitle(t, brand) : undefined;
  };
  const label = ((no: number | undefined | null, fallbackTitle?: string) => {
    const n = name(no, fallbackTitle);
    if (no == null) return n ?? 'product';
    return n ? `#${no}, ${n}` : `#${no}`;
  }) as Labeler;
  label.nameOf = name;
  return label;
}
