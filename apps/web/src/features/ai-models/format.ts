/** Number formats for the AI Models pages. */

export function formatMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return "—";
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`;
}

export function formatUsd(usd: number | null | undefined): string {
  if (usd === null || usd === undefined) return "—";
  if (usd === 0) return "$0";
  return usd < 0.01 ? `$${usd.toFixed(4)}` : usd < 100 ? `$${usd.toFixed(2)}` : `$${Math.round(usd).toLocaleString("en-US")}`;
}

export function formatCount(n: number): string {
  return n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 10_000 ? `${Math.round(n / 1000)}k` : n.toLocaleString("en-US");
}

export function failRate(calls: number, failed: number): string {
  if (!calls) return "—";
  const pct = (failed / calls) * 100;
  return pct === 0 ? "0%" : pct < 1 ? "<1%" : `${Math.round(pct)}%`;
}

/** The window the pages offer, from ?days=. */
export function pickDays(value: string | undefined): 1 | 7 | 30 {
  return value === "1" ? 1 : value === "30" ? 30 : 7;
}
