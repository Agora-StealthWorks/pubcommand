/** Joe's Live Boards look (from Joe's Sandlot): dark stage, Playfair Display numbers, one color per group. */

export const FONT_HREF = "https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@0,600;0,700;1,600;1,700&family=Roboto:wght@400;500;700&display=swap";
export const SERIF = "'Playfair Display', Georgia, 'Times New Roman', serif";
export const SANS = "Roboto, -apple-system, system-ui, 'Segoe UI', Helvetica, Arial, sans-serif";

export type GroupStyle = { bg: string; bar: string; wordmark: string; wordmarkStyle: "serif" | "sans" | "caps" };

const STYLES: Record<string, GroupStyle> = {
  maha: { bg: "#2b614a", bar: "#3f8a68", wordmark: "MAHA", wordmarkStyle: "serif" },
  banyan: { bg: "#e85d00", bar: "#ff8a3d", wordmark: "BANYAN HILL", wordmarkStyle: "caps" },
  paradigm: { bg: "#00263e", bar: "#1d5b85", wordmark: "paradigm", wordmarkStyle: "sans" },
  oxford: { bg: "#6e2231", bar: "#c9566c", wordmark: "OXFORD GROUP", wordmarkStyle: "serif" },
  crowdability: { bg: "#1b6b78", bar: "#3aa3b3", wordmark: "crowdability", wordmarkStyle: "sans" },
  validea: { bg: "#283449", bar: "#5b7299", wordmark: "VALIDEA", wordmarkStyle: "caps" },
};

export function groupStyle(id: string, name: string): GroupStyle {
  return STYLES[id] ?? { bg: "#2a3138", bar: "#0693e3", wordmark: name.toUpperCase(), wordmarkStyle: "caps" };
}

export const ALL_GROUPS_BAR = "#0693e3";
export const STAGE_BG = "radial-gradient(130% 90% at 50% -20%, #232a30 0%, #16191c 55%), linear-gradient(rgba(6,147,227,0.05), rgba(6,147,227,0) 40%)";

export function money(n: number): string {
  return n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
}

/** $4.6k, $581, $15.8k */
export function short(n: number): string {
  if (n >= 1000) return `$${(n / 1000).toFixed(n >= 100_000 ? 0 : 1).replace(/\.0$/, "")}k`;
  return `$${Math.round(n)}`;
}

export function hourLabel(h: number): string {
  return `${h % 12 === 0 ? 12 : h % 12}${h < 12 ? "a" : "p"}`;
}

export function timeET(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });
}

/** The current Eastern hour (bars after it are future hours, drawn empty). */
export function currentHourET(now = new Date()): number {
  return Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" }).format(now));
}
