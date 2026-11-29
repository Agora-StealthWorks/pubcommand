/**
 * Reporting → Sales capture. The daily Agora sheet is wiped every morning and then holds yesterday's rows, so an
 * hourly job saves every day it sees. A day that drops off the sheet is never touched again.
 *
 * - Daily sheet: rows replace the stored rows for the dates they cover (daily wins over history for a date).
 * - History sheet: imported in blocks; a re-run first removes its own earlier rows; dates the daily sheet already
 *   saved are skipped.
 */
import { gzipSync } from "node:zlib";
import { appendPlatformAudit, platformTx } from "@pubcommand/db";
import { reportingTx } from "./db";
import { googleToken, loadConnection, parseCsv } from "@/features/trackrecord/record/connection";
import { contentHash, effectiveMapping, missingRequired, normalizeSheet, nyDate, cellText, type SalesMapping, type SalesRow } from "./fields";

export const DAILY_SOURCE = "sales_daily";
export const HISTORY_SOURCE = "sales_history";
export const HISTORY_BLOCK = 25_000;
const LAST_COLUMN = "BZ";

type Fetch = typeof fetch;

/**
 * Rows `fromRow`..`toRow` (1-based, inclusive) of a tab. The service account (Admin → Track Record) when it is set
 * up, else the sheet's public CSV ("anyone with the link can view"). Empty tab = the first tab.
 */
export async function readSheetRows(sheetId: string, tab: string, fromRow: number, toRow: number, fetchImpl: Fetch = fetch): Promise<unknown[][]> {
  const token = await googleToken(await loadConnection(), fetchImpl).catch(() => null);
  const cells = `A${fromRow}:${LAST_COLUMN}${toRow}`;
  if (token) {
    const range = tab ? `'${tab.replace(/'/g, "''")}'!${cells}` : cells;
    const response = await fetchImpl(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values/${encodeURIComponent(range)}?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER`,
      { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(60_000), cache: "no-store" },
    );
    if (response.ok) return (((await response.json()) as { values?: unknown[][] }).values ?? []) as unknown[][];
    if (response.status !== 403 && response.status !== 404) throw new Error(`Google Sheets error ${response.status}.`);
  }
  const params = new URLSearchParams({ tqx: "out:csv", range: cells, headers: "0" });
  if (tab) params.set("sheet", tab);
  const response = await fetchImpl(`https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/gviz/tq?${params}`, {
    signal: AbortSignal.timeout(60_000),
    cache: "no-store",
    redirect: "follow",
  });
  const text = await response.text();
  if (!response.ok || /^\s*<!DOCTYPE|<html/i.test(text)) {
    throw new Error("The sheet could not be read. Share it as Viewer with the service account email, or set it to \"anyone with the link can view\".");
  }
  return parseCsv(text).filter((row) => row.some((cell) => cell !== ""));
}

/** Sale dates (YYYY-MM-DD) → Date at UTC midnight for the DATE column. */
const asDate = (day: string) => new Date(`${day}T00:00:00.000Z`);

function toRecord(row: SalesRow, captureId: string) {
  const { saleDate, revenueCents, extra, ...rest } = row;
  return { ...rest, saleDate: asDate(saleDate), revenueCents: BigInt(revenueCents), extra: extra ?? undefined, captureId };
}

function totals(rows: SalesRow[]) {
  return rows.reduce((t, r) => ({ orders: t.orders + r.orders, revenueCents: t.revenueCents + r.revenueCents }), { orders: 0, revenueCents: 0 });
}

export type CaptureSummary = { status: "SAVED" | "SKIPPED" | "FAILED"; message: string; rows: number; dates: string[] };

async function failSource(id: string, message: string): Promise<CaptureSummary> {
  await platformTx((tx) => tx.reportSource.update({ where: { id }, data: { status: "FAILED", lastError: message, lastSyncAt: new Date() } }));
  return { status: "FAILED", message, rows: 0, dates: [] };
}

/** Read the header row and save it (and a guessed mapping when there is none yet). */
export async function checkSourceHeaders(id: string, fetchImpl: Fetch = fetch): Promise<{ headers: string[]; mapping: SalesMapping }> {
  const source = await platformTx((tx) => tx.reportSource.findUniqueOrThrow({ where: { id } }));
  const headers = ((await readSheetRows(source.spreadsheetId, source.tab, 1, 1, fetchImpl))[0] ?? []).map(cellText);
  const mapping = effectiveMapping(source.mapping, headers);
  await platformTx((tx) => tx.reportSource.update({ where: { id }, data: { headers, mapping, lastError: null } }));
  return { headers, mapping };
}

/** Save the daily sheet. Safe to run any time: an unchanged or empty sheet changes nothing. */
export async function captureDaily(options: { trigger?: string; now?: Date; fetchImpl?: Fetch } = {}): Promise<CaptureSummary> {
  const now = options.now ?? new Date();
  const source = await platformTx((tx) => tx.reportSource.findUnique({ where: { id: DAILY_SOURCE } }));
  if (!source || !source.enabled) return { status: "SKIPPED", message: "The daily sheet is turned off.", rows: 0, dates: [] };
  if (!source.spreadsheetId) return { status: "SKIPPED", message: "No daily sheet yet: paste its link on Reporting → Sources.", rows: 0, dates: [] };
  let values: unknown[][];
  try {
    values = await readSheetRows(source.spreadsheetId, source.tab, 1, 200_000, options.fetchImpl);
  } catch (error) {
    return failSource(source.id, error instanceof Error ? error.message : "The sheet could not be read.");
  }
  const headers = (values[0] ?? []).map(cellText);
  const mapping = effectiveMapping(source.mapping, headers);
  const missing = missingRequired(mapping);
  if (missing.length) {
    await platformTx((tx) => tx.reportSource.update({ where: { id: source.id }, data: { headers, mapping } }));
    return failSource(source.id, `Map these columns on Reporting → Sources: ${missing.join(", ")}.`);
  }
  const hash = contentHash(values);
  const result = normalizeSheet(values, mapping, nyDate(now, -1));
  if (hash === source.lastHash || result.rows.length === 0) {
    const message = result.rows.length === 0 ? "The sheet is empty right now (it is being refreshed). Nothing changed." : "No change since the last read.";
    await platformTx((tx) => tx.reportSource.update({ where: { id: source.id }, data: { headers, mapping, status: "OK", lastError: null, lastSyncAt: now } }));
    return { status: "SKIPPED", message, rows: 0, dates: [] };
  }
  const dates = [...new Set(result.rows.map((r) => r.saleDate))].sort();
  const sum = totals(result.rows);
  const capture = await reportingTx(async (tx) => {
    const capture = await tx.salesCapture.create({
      data: {
        sourceId: source.id,
        capturedAt: now,
        dates,
        rowCount: result.rows.length,
        orders: sum.orders,
        revenueCents: BigInt(sum.revenueCents),
        contentHash: hash,
        trigger: options.trigger ?? "schedule",
        raw: gzipSync(Buffer.from(JSON.stringify(values))),
        note: noteFor(result),
      },
    });
    await tx.salesRecord.deleteMany({ where: { saleDate: { in: dates.map(asDate) } } });
    for (let i = 0; i < result.rows.length; i += 1000) {
      await tx.salesRecord.createMany({ data: result.rows.slice(i, i + 1000).map((row) => toRecord(row, capture.id)) });
    }
    await tx.reportSource.update({ where: { id: source.id }, data: { headers, mapping, status: "OK", lastError: null, lastSyncAt: now, lastHash: hash } });
    return capture;
  });
  await appendPlatformAudit({ action: "reporting.sales.captured", targetType: "sales_capture", targetId: capture.id, metadata: { source: source.id, rows: result.rows.length, dates, rejected: result.rejected } });
  return { status: "SAVED", message: `Saved ${result.rows.length} rows for ${dates.join(", ")}.`, rows: result.rows.length, dates };
}

function noteFor(result: { rejected: number; nonUsd: number }): string | null {
  const parts = [];
  if (result.rejected) parts.push(`${result.rejected} rows skipped (number or date not readable)`);
  if (result.nonUsd) parts.push(`${result.nonUsd} rows not in USD`);
  return parts.length ? parts.join("; ") : null;
}

/** Start (or restart) the history import: removes the rows an earlier history import saved. */
export async function startHistoryImport(): Promise<void> {
  await reportingTx(async (tx) => {
    const old = await tx.salesCapture.findMany({ where: { sourceId: HISTORY_SOURCE }, select: { id: true } });
    for (const capture of old) await tx.salesRecord.deleteMany({ where: { captureId: capture.id } });
    await tx.salesCapture.deleteMany({ where: { sourceId: HISTORY_SOURCE } });
    await tx.reportSource.update({ where: { id: HISTORY_SOURCE }, data: { status: "RUNNING", cursor: 2, lastError: null } });
  });
}

/**
 * Import history blocks until done or `budgetMs` runs out. Runs from the job every few minutes while the import is
 * RUNNING, so a long sheet survives restarts.
 */
export async function stepHistoryImport(options: { budgetMs?: number; fetchImpl?: Fetch } = {}): Promise<{ status: string; rows: number; nextRow: number }> {
  const started = Date.now();
  let imported = 0;
  for (;;) {
    const source = await platformTx((tx) => tx.reportSource.findUnique({ where: { id: HISTORY_SOURCE } }));
    if (!source || source.status !== "RUNNING") return { status: source?.status ?? "MISSING", rows: imported, nextRow: source?.cursor ?? 0 };
    try {
      const headers = ((await readSheetRows(source.spreadsheetId, source.tab, 1, 1, options.fetchImpl))[0] ?? []).map(cellText);
      const mapping = effectiveMapping(source.mapping, headers);
      const missing = missingRequired(mapping);
      if (!mapping.saleDate) missing.push("Sale date");
      if (missing.length) throw new Error(`Map these columns on Reporting → Sources: ${missing.join(", ")}.`);
      const from = Math.max(2, source.cursor);
      const block = await readSheetRows(source.spreadsheetId, source.tab, from, from + HISTORY_BLOCK - 1, options.fetchImpl);
      const result = normalizeSheet(block, mapping, null, headers);
      const done = block.length < HISTORY_BLOCK;
      await reportingTx(async (tx) => {
        // The daily sheet wins for the dates it saved.
        const dailyDates = new Set(
          (await tx.salesCapture.findMany({ where: { sourceId: DAILY_SOURCE }, select: { dates: true } })).flatMap((c) => c.dates),
        );
        const rows = result.rows.filter((r) => !dailyDates.has(r.saleDate));
        const sum = totals(rows);
        const capture = await tx.salesCapture.create({
          data: {
            sourceId: HISTORY_SOURCE,
            dates: rows.length ? [rows.reduce((a, r) => (r.saleDate < a ? r.saleDate : a), rows[0]!.saleDate), rows.reduce((a, r) => (r.saleDate > a ? r.saleDate : a), rows[0]!.saleDate)] : [],
            rowCount: rows.length,
            orders: sum.orders,
            revenueCents: BigInt(sum.revenueCents),
            contentHash: contentHash(block),
            trigger: "import",
            note: [`Sheet rows ${from}–${from + block.length - 1}`, noteFor(result)].filter(Boolean).join("; "),
          },
        });
        for (let i = 0; i < rows.length; i += 1000) {
          await tx.salesRecord.createMany({ data: rows.slice(i, i + 1000).map((row) => toRecord(row, capture.id)) });
        }
        imported += rows.length;
        await tx.reportSource.update({
          where: { id: HISTORY_SOURCE },
          data: { headers, mapping, cursor: from + block.length, status: done ? "OK" : "RUNNING", lastSyncAt: new Date(), lastError: null },
        });
      });
      if (done) {
        await appendPlatformAudit({ action: "reporting.sales.history_imported", targetType: "report_source", targetId: HISTORY_SOURCE, metadata: { lastRow: from + block.length - 1 } });
        return { status: "OK", rows: imported, nextRow: from + block.length };
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "The history sheet could not be read.";
      await failSource(HISTORY_SOURCE, message);
      return { status: "FAILED", rows: imported, nextRow: source.cursor };
    }
    if (Date.now() - started > (options.budgetMs ?? 4 * 60_000)) {
      const source = await platformTx((tx) => tx.reportSource.findUnique({ where: { id: HISTORY_SOURCE } }));
      return { status: source?.status ?? "RUNNING", rows: imported, nextRow: source?.cursor ?? 0 };
    }
  }
}
