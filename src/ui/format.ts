export function money(n?: number | null, digits = 0): string {
  if (n == null) return '–';
  if (Math.abs(n) >= 100_000) return '$' + (n / 1000).toFixed(1) + 'K';
  return '$' + n.toLocaleString(undefined, { maximumFractionDigits: digits });
}
export function compact(n?: number | null): string {
  if (n == null) return '–';
  if (Math.abs(n) >= 10_000) return (n / 1000).toFixed(1).replace(/\.0$/, '') + 'K';
  return n.toLocaleString();
}
export function pct(n?: number | null, digits = 1): string {
  return n == null ? '–' : (n * 100).toFixed(digits) + '%';
}
export function mmss(sec?: number | null): string {
  if (sec == null) return '';
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
export function ago(at: number, now: number): string {
  const s = Math.max(0, Math.round((now - at) / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m`;
}
