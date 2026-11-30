import type { Prisma } from "@pubcommand/db";
import { parseSheetUrl } from "../../../../../../modules/performance/sources";
import { SHEET_FIELDS } from "../../../../../../modules/performance/record-sheet";

const SOURCES = new Set(["AIRTABLE", "GSHEET", "NONE"]);
const KINDS = new Set(["TRADING", "HYBRID", "INVESTING"]);
const BENCHMARKS = new Set(["SPY", "QQQ", "IWM", "DIA", "MDY"]);

/** The settings form (ServiceSettingsForm) → the columns to save, or the first problem to show. */
export function parseServiceForm(formData: FormData) {
  const source = String(formData.get("source") ?? "NONE");
  if (!SOURCES.has(source)) return { ok: false as const, error: "Pick where the trades come from." };
  const airtablePubCode = String(formData.get("airtablePubCode") ?? "").trim().toUpperCase() || null;
  if (source === "AIRTABLE" && !airtablePubCode) return { ok: false as const, error: "Pick the publication's Pub Code in the Airtable." };

  const sheetText = String(formData.get("sheet") ?? "").trim();
  const parsed = sheetText ? parseSheetUrl(sheetText) : null;
  if (source === "GSHEET" && !parsed) return { ok: false as const, error: "Paste the Google Sheet's link (or its id)." };

  // Per-tab choices from the "Tabs found" table (only tabs a sync has found are listed there).
  const tabs: { tab: string; portfolio: string; inHeadline: boolean; include: boolean }[] = [];
  for (let i = 0; i < 40; i++) {
    const tab = String(formData.get(`tab_${i}`) ?? "").trim();
    if (!tab) continue;
    if (tabs.some((t) => t.tab === tab)) continue;
    tabs.push({ tab: tab.slice(0, 120), portfolio: String(formData.get(`tabPortfolio_${i}`) ?? "").trim().slice(0, 120), inHeadline: formData.get(`tabHeadline_${i}`) === "on", include: formData.get(`tabInclude_${i}`) === "on" });
  }

  const columnMap: Record<string, string> = {};
  for (const field of SHEET_FIELDS) {
    const header = String(formData.get(`col_${field}`) ?? "").trim();
    if (header) columnMap[field] = header.slice(0, 120);
  }
  const editorAliases: Record<string, string> = {};
  for (const line of String(formData.get("editorAliases") ?? "").split(/\r?\n/)) {
    const m = /^\s*([^=]+?)\s*=\s*(.+?)\s*$/.exec(line);
    if (m) editorAliases[m[1]!.slice(0, 40)] = m[2]!.slice(0, 120);
  }
  const airtablePortfolios: Record<string, { include: boolean; label: string }> = {};
  for (let i = 0; i < 60; i++) {
    const name = String(formData.get(`pf_name_${i}`) ?? "");
    if (!name) continue;
    airtablePortfolios[name] = { include: formData.get(`pf_include_${i}`) === "on", label: String(formData.get(`pf_label_${i}`) ?? "").trim().slice(0, 120) };
  }
  const kind = String(formData.get("kind") ?? "TRADING");
  const benchmark = String(formData.get("benchmark") ?? "SPY");

  const data = {
    source,
    airtablePubCode,
    airtablePortfolios: airtablePortfolios as Prisma.InputJsonValue,
    sheetId: parsed?.sheetId ?? null,
    sheetTabs: tabs as Prisma.InputJsonValue,
    columnMap: columnMap as Prisma.InputJsonValue,
    editorAliases: editorAliases as Prisma.InputJsonValue,
    kind: KINDS.has(kind) ? kind : "TRADING",
    weighted: formData.get("weighted") === "on",
    byEditor: formData.get("byEditor") === "on",
    premiumCapture: formData.get("premiumCapture") === "on",
    benchmark: BENCHMARKS.has(benchmark) ? benchmark : "SPY",
  };
  return { ok: true as const, data };
}
