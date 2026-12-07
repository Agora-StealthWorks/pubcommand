/**
 * Publication track records: read each publication's source and replace its stored trades. The source is the
 * record, so a row corrected or removed there is corrected or removed here on the next sync. Nothing is ever
 * written back to Airtable or the sheet. Live portfolios that follow the publication are refreshed after each
 * successful sync (../live.ts).
 */
import { type Prisma, rawPrisma, tenantDb, withOrgContext } from "@pubcommand/db";
import { isoDate } from "@pubcommand/market";
import { market } from "@/features/charts/market";
import { syncLivePortfoliosForService } from "../live";
import { marketConnected } from "../prices";
import { readAirtablePositions, tradesByPosition, type PortfolioChoice } from "../../../../../../modules/performance/record-airtable";
import { readSheetWorkbook, type DetectedTab, type SheetField } from "../../../../../../modules/performance/record-sheet";
import { benchmarkReturn, type Bar } from "../../../../../../modules/performance/record-stats";
import type { RecordIssue, RecordTrade } from "../../../../../../modules/performance/record-trade";
import { airtableAccess, airtableRecords, formulaText, googleToken, loadConnection, sheetWorkbook } from "./connection";

export type ServiceRow = Awaited<ReturnType<ReturnType<typeof tenantDb>["trackRecordService"]["findMany"]>>[number];
export type SheetTab = { tab: string; portfolio: string; inHeadline: boolean; include: boolean };

/** The per-tab choices someone made in Settings (tabs not listed are read with the defaults). */
export function serviceTabs(service: Pick<ServiceRow, "sheetTabs">): SheetTab[] {
  if (!Array.isArray(service.sheetTabs)) return [];
  return (service.sheetTabs as Partial<SheetTab>[])
    .filter((t) => typeof t?.tab === "string" && t.tab.trim())
    .map((t) => ({ tab: t.tab!.trim(), portfolio: (t.portfolio ?? "").trim(), inHeadline: t.inHeadline !== false, include: t.include !== false }));
}

/** Tabs found on the last sheet sync. */
export function detectedTabs(service: Pick<ServiceRow, "detectedTabs">): DetectedTab[] {
  return Array.isArray(service.detectedTabs) ? (service.detectedTabs as DetectedTab[]) : [];
}

export function stringMap(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).filter(([, v]) => typeof v === "string" && v.trim()).map(([k, v]) => [k, String(v).trim()]));
}

export function portfolioChoices(value: unknown): Record<string, PortfolioChoice> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Record<string, PortfolioChoice> = {};
  for (const [name, raw] of Object.entries(value as Record<string, { include?: unknown; label?: unknown }>)) {
    out[name] = { include: raw?.include !== false, label: typeof raw?.label === "string" ? raw.label : "" };
  }
  return out;
}

/** A readable reason for a failed read; a network failure says who could not be reached. */
function failure(error: unknown, service: string, fallback: string): string {
  if (!(error instanceof Error)) return fallback;
  if (error.name === "TimeoutError" || error.name === "AbortError") return `${service} took too long to answer. It will be tried again next hour.`;
  if (error.message === "fetch failed" || error instanceof TypeError) return `${service} could not be reached. It will be tried again next hour.`;
  return error.message;
}

export type ReadOutcome = { ok: true; trades: RecordTrade[]; issues: RecordIssue[]; tabs?: DetectedTab[] } | { ok: false; message: string };

/** Read a publication's source into trades (no database writes). */
export async function readService(service: ServiceRow, fetchImpl: typeof fetch = fetch): Promise<ReadOutcome> {
  const connection = await loadConnection();
  if (service.source === "AIRTABLE") {
    const access = airtableAccess(connection);
    if (!access) return { ok: false, message: "The shared Airtable is not connected yet (admin console → Track Record)." };
    if (!service.airtablePubCode) return { ok: false, message: "Pick this publication's Airtable Pub Code in Settings." };
    try {
      const portfolios = await airtableRecords(access, access.tables.portfolios, `{Pub Code} = ${formulaText(service.airtablePubCode)}`, fetchImpl);
      const names = portfolios.map((p) => String(p.fields["Portfolio Name"] ?? "")).filter(Boolean);
      const positions = [];
      const trades = [];
      for (const name of names) {
        positions.push(...(await airtableRecords(access, access.tables.positions, `FIND(${formulaText(name)}, ARRAYJOIN({Portfolio Name (from Portfolio)}))`, fetchImpl)));
        trades.push(...(await airtableRecords(access, access.tables.trades, `FIND(${formulaText(name)}, ARRAYJOIN({Portfolio (from Parent Position)}))`, fetchImpl)));
      }
      const unique = [...new Map(positions.map((p) => [p.id, p])).values()];
      const result = readAirtablePositions(unique, tradesByPosition([...new Map(trades.map((t) => [t.id, t])).values()]), portfolioChoices(service.airtablePortfolios));
      return { ok: true, ...result };
    } catch (error) {
      return { ok: false, message: failure(error, "Airtable", "Airtable could not be read.") };
    }
  }
  if (service.source === "GSHEET") {
    if (!service.sheetId) return { ok: false, message: "Add the sheet link in Settings." };
    const token = await googleToken(connection, fetchImpl).catch(() => null);
    try {
      const workbook = await sheetWorkbook(service.sheetId, token, fetchImpl);
      const result = readSheetWorkbook(workbook, serviceTabs(service), {
        overrides: stringMap(service.columnMap) as Partial<Record<SheetField, string>>,
        editorAliases: stringMap(service.editorAliases),
      });
      if (!result.tabs.some((t) => t.read)) return { ok: false, message: "No tab in this sheet has a trade list (a header row with Symbol and Open date)." };
      return { ok: true, trades: result.trades, issues: result.issues, tabs: result.tabs };
    } catch (error) {
      return { ok: false, message: failure(error, "Google Sheets", "The sheet could not be read.") };
    }
  }
  return { ok: false, message: "This publication is not tracked." };
}

/** Daily closes of a benchmark from a date to today; empty when market data is off or fails. */
export async function benchmarkBars(ticker: string, from: string): Promise<Bar[]> {
  if (!marketConnected()) return [];
  try {
    const series = await market().dailyBars(ticker, from, isoDate(Date.now()));
    return series.bars.map((b) => ({ date: isoDate(b.t), close: b.c })).sort((a, b) => a.date.localeCompare(b.date));
  } catch {
    return [];
  }
}

/** Rows per insert. Smaller batches keep each statement short; the whole swap still runs in one transaction. */
export const TRADE_BATCH = 500;
/**
 * Time allowed for the delete-and-insert swap. Prisma's default of 5 s was too short for large records in
 * production (P2028 at 7 s); the swap stays one transaction so readers never see a half-replaced record.
 */
export const REPLACE_TIMEOUT_MS = 120_000;

/** Replace a publication's stored trades with `rows` in one transaction (all or nothing). */
export async function replaceTrades(organizationId: string, serviceId: string, rows: Prisma.TrackRecordTradeCreateManyInput[]): Promise<void> {
  await withOrgContext(
    rawPrisma(),
    organizationId,
    async (tx) => {
      await tx.trackRecordTrade.deleteMany({ where: { organizationId, serviceId } });
      for (let i = 0; i < rows.length; i += TRADE_BATCH) await tx.trackRecordTrade.createMany({ data: rows.slice(i, i + TRADE_BATCH), skipDuplicates: true });
    },
    { timeout: REPLACE_TIMEOUT_MS, maxWait: 10_000 },
  );
}

export type SyncResult = { ok: boolean; trades: number; issues: number; message: string };

/** Read one publication's source and replace its trades. Records the outcome on the settings row. */
export async function syncService(organizationId: string, service: ServiceRow, fetchImpl: typeof fetch = fetch): Promise<SyncResult> {
  const db = tenantDb(organizationId);
  const read = await readService(service, fetchImpl);
  if (!read.ok) {
    await db.trackRecordService.updateMany({ where: { id: service.id }, data: { lastSyncAt: new Date(), lastSyncOk: false, lastSyncMessage: read.message } });
    return { ok: false, trades: 0, issues: 0, message: read.message };
  }
  const earliest = read.trades.reduce<string | null>((min, t) => (min === null || t.openDate < min ? t.openDate : min), null);
  const bars = earliest ? await benchmarkBars(service.benchmark || "SPY", earliest) : [];
  const rows = read.trades.map((t) => ({
    organizationId,
    brandId: service.brandId,
    serviceId: service.id,
    sourceKey: t.sourceKey.slice(0, 500),
    tab: t.tab,
    row: t.row,
    portfolio: t.portfolio,
    editor: t.editor,
    name: t.name.slice(0, 300),
    symbol: t.symbol.slice(0, 200),
    underlying: t.underlying.slice(0, 50),
    assetType: t.assetType,
    side: t.side,
    status: t.status,
    openDate: new Date(`${t.openDate}T00:00:00Z`),
    closeDate: t.closeDate ? new Date(`${t.closeDate}T00:00:00Z`) : null,
    entryPrice: t.entryPrice,
    exitPrice: t.exitPrice,
    returnPct: t.returnPct,
    weight: t.weight,
    premiumCapture: t.premiumCapture,
    holdDays: t.holdDays,
    benchReturnPct: bars.length ? benchmarkReturn(bars, t.openDate, t.closeDate) : null,
    airtableId: t.airtableId,
  }));
  await replaceTrades(organizationId, service.id, rows);
  const closed = rows.filter((r) => r.status === "CLOSED").length;
  const tabsRead = read.tabs?.filter((t) => t.read).length;
  const message = `${rows.length} trades read (${closed} closed)${tabsRead !== undefined ? ` from ${tabsRead} tab${tabsRead === 1 ? "" : "s"}` : ""}${read.issues.length ? `, ${read.issues.length} rows need a look` : ""}.`;
  await db.trackRecordService.updateMany({
    where: { id: service.id },
    data: { lastSyncAt: new Date(), lastSyncOk: true, lastSyncMessage: message, lastSyncIssues: read.issues.slice(0, 300), ...(read.tabs ? { detectedTabs: read.tabs } : {}) },
  });
  await syncLivePortfoliosForService(organizationId, service.id);
  return { ok: true, trades: rows.length, issues: read.issues.length, message };
}
