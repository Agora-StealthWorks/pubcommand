/**
 * Reporting → the history import reads every tab of the history spreadsheet (one tab per year or quarter), one
 * after another. Pure helpers: progress, overlap and cut-off checks, and reading tab names from a public sheet.
 */

/** A tab of the spreadsheet. `gid` is Google's tab id (needed for the public CSV export of a tab other than the first). */
export type TabRef = { name: string; gid: string | null };

/** A tab to import: which sheet it is in, and how it is shown ("Sheet 2 · 2023"). */
export type ImportTab = TabRef & { sheetId: string; label: string };

export type TabProgress = ImportTab & {
  /** Non-blank data rows read from the tab so far (header excluded). */
  sheetRows: number;
  /** Sales rows saved from it. */
  saved: number;
  first: string | null;
  last: string | null;
  done: boolean;
};

/** `runId` changes on every start, so a step left over from an earlier run cannot write into a new one. */
export type HistoryProgress = { tabs: TabProgress[]; index: number; runId?: string };

/** Exports from Agora's reporting tool stop at this many rows: a tab with exactly this many was probably cut off. */
export const EXPORT_ROW_LIMIT = 50_000;

export function newProgress(tabs: ImportTab[], runId?: string): HistoryProgress {
  return { tabs: tabs.map((t) => ({ ...t, sheetRows: 0, saved: 0, first: null, last: null, done: false })), index: 0, runId };
}

export function readProgress(value: unknown): HistoryProgress | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Partial<HistoryProgress>;
  if (!Array.isArray(v.tabs) || typeof v.index !== "number") return null;
  return { tabs: v.tabs as TabProgress[], index: v.index, runId: typeof v.runId === "string" ? v.runId : undefined };
}

export type Overlap = { a: string; b: string; from: string; to: string };

/** Tabs whose date ranges share days: their rows would be counted twice if the same sales are in both. */
export function overlaps(tabs: Pick<TabProgress, "label" | "first" | "last">[]): Overlap[] {
  const out: Overlap[] = [];
  const dated = tabs.filter((t) => t.first && t.last);
  for (let i = 0; i < dated.length; i++) {
    for (let j = i + 1; j < dated.length; j++) {
      const a = dated[i]!;
      const b = dated[j]!;
      const from = a.first! > b.first! ? a.first! : b.first!;
      const to = a.last! < b.last! ? a.last! : b.last!;
      if (from <= to) out.push({ a: a.label, b: b.label, from, to });
    }
  }
  return out;
}

/** Tabs that look cut off by the export limit. */
export function cutOff(tabs: Pick<TabProgress, "label" | "sheetRows" | "done">[]): string[] {
  return tabs.filter((t) => t.done && t.sheetRows === EXPORT_ROW_LIMIT).map((t) => t.label);
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", "#39": "'" };
const decode = (text: string) =>
  text
    .replace(/&(amp|lt|gt|quot|apos|#39);/g, (_, e: string) => ENTITIES[e] ?? "")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)))
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\(["'\\/])/g, "$1")
    .trim();

/** "Sheet 2 · 2023" (or just the tab name when there is one sheet, or "Sheet 2" for its only tab). */
export function tabLabel(sheetNumber: number, sheetCount: number, tabName: string, tabCount: number): string {
  if (sheetCount <= 1) return tabName || "First tab";
  return tabCount <= 1 || !tabName ? `Sheet ${sheetNumber}` : `Sheet ${sheetNumber} · ${tabName}`;
}

/**
 * Tab names and ids from the public "htmlview" page of a sheet shared "anyone with the link" (used when no service
 * account is set up). Reads both the tab buttons and the script list the page carries; in the page's order.
 */
export function tabsFromHtmlview(html: string): TabRef[] {
  const found = new Map<string, string>();
  for (const m of html.matchAll(/name:\s*"((?:[^"\\]|\\.)*)"[^{}]*?gid:\s*"(\d+)"/g)) found.set(m[2]!, decode(m[1]!));
  for (const m of html.matchAll(/id="sheet-button-(\d+)"[^>]*>\s*<a[^>]*>([\s\S]*?)<\/a>/g)) {
    if (!found.has(m[1]!)) found.set(m[1]!, decode(m[2]!.replace(/<[^>]+>/g, "")));
  }
  return [...found].map(([gid, name]) => ({ name, gid })).filter((t) => t.name);
}
