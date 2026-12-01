/**
 * Reporting → Sales capture. The daily Agora sheet is wiped every morning and then holds yesterday's rows, so an
 * hourly job saves every day it sees. A day that drops off the sheet is never touched again.
 *
 * - Daily sheet: rows replace the stored rows for the dates they cover (daily wins over history for a date).
 * - History sheet: every tab (one per year or quarter), each in blocks; a re-run first removes its own earlier rows;
 *   dates the daily sheet already saved are skipped.
 */
import { randomUUID } from "node:crypto";
import { gzipSync } from "node:zlib";
import { appendPlatformAudit, platformTx, Prisma } from "@pubcommand/db";
import { reportingTx } from "./db";
import { googleToken, loadConnection } from "@/features/trackrecord/record/connection";
import { parseCsvRows } from "./csv";
import { cutOff, newProgress, overlaps, readProgress, tabLabel, tabsFromHtmlview, type HistoryProgress, type ImportTab, type TabRef } from "./history-tabs";
import { contentHash, effectiveMapping, missingRequired, normalizeSheet, nyDate, cellText, type SalesMapping, type SalesRow } from "./fields";

export const DAILY_SOURCE = "sales_daily";
export const HISTORY_SOURCE = "sales_history";
export const HISTORY_BLOCK = 25_000;
/** Daily-sheet rows older than this are not saved (they would replace a whole saved day). */
export const DAILY_MAX_AGE_DAYS = 7;
const LAST_COLUMN = "BZ";

type Fetch = typeof fetch;

/**
 * Rows `fromRow`..`toRow` (1-based, inclusive) of a tab. The service account (Admin → Track Record) when it is set
 * up, else the sheet's public CSV ("anyone with the link can view"). Empty tab = the first tab.
 */
export async function readSheetRows(sheetId: string, tab: string, fromRow: number, toRow: number, fetchImpl: Fetch = fetch, options: { keepBlank?: boolean; gid?: string | null } = {}): Promise<unknown[][]> {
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
  // Without the service account: the first tab's plain CSV export (exact cell text), or for a named tab the
  // gviz CSV, which guesses one type per column and can blank cells of the other type. The service account avoids both.
  const params = new URLSearchParams({ tqx: "out:csv", range: cells, headers: "0" });
  if (tab) params.set("sheet", tab);
  // A tab whose id (gid) is known is exported as plain CSV too.
  const exported = !tab || Boolean(options.gid);
  const url = exported
    ? `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/export?format=csv${options.gid ? `&gid=${encodeURIComponent(options.gid)}` : ""}`
    : `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/gviz/tq?${params}`;
  const response = await fetchImpl(url, {
    signal: AbortSignal.timeout(60_000),
    cache: "no-store",
    redirect: "follow",
  });
  const text = await response.text();
  if (!response.ok || /^\s*<!DOCTYPE|<html/i.test(text)) {
    throw new Error("The sheet could not be read. Share it as Viewer with the service account email, or set it to \"anyone with the link can view\".");
  }
  const rows = exported ? parseCsvRows(text).slice(fromRow - 1, toRow) : parseCsvRows(text);
  return options.keepBlank ? rows : rows.filter((row) => row.some((cell) => cell !== ""));
}

/** Sale dates (YYYY-MM-DD) → Date at UTC midnight for the DATE column. */
const asDate = (day: string) => new Date(`${day}T00:00:00.000Z`);

function toRecord(row: SalesRow, captureId: string) {
  const { saleDate, mailDate, revenueCents, extra, ...rest } = row;
  return { ...rest, saleDate: asDate(saleDate), mailDate: mailDate ? asDate(mailDate) : null, revenueCents: BigInt(revenueCents), extra: extra ?? undefined, captureId };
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
  // The mapping is part of the hash: after a mapping change the same sheet is read again (and replaces its day).
  const hash = contentHash([values, mapping]);
  const normalized = normalizeSheet(values, mapping, nyDate(now, -1));
  // The daily sheet holds yesterday. A stray row for an older day must not replace that whole saved day.
  const cutoff = nyDate(now, -DAILY_MAX_AGE_DAYS);
  const result = { ...normalized, rows: normalized.rows.filter((r) => r.saleDate >= cutoff), tooOld: normalized.rows.filter((r) => r.saleDate < cutoff).length };
  // A sheet already saved once (even before a mapping change reset lastHash) is not saved again under a new date.
  const seen = hash === source.lastHash || Boolean(await platformTx((tx) => tx.salesCapture.findFirst({ where: { sourceId: source.id, contentHash: hash }, select: { id: true } })));
  if (seen || result.rows.length === 0) {
    const message = seen ? "No change since the last read." : result.tooOld ? `Only rows older than ${DAILY_MAX_AGE_DAYS} days; nothing saved.` : "The sheet is empty right now (it is being refreshed). Nothing changed.";
    await platformTx((tx) => tx.reportSource.update({ where: { id: source.id }, data: { headers, mapping, status: "OK", lastError: null, lastSyncAt: now } }));
    return { status: "SKIPPED", message, rows: 0, dates: [] };
  }
  const dates = [...new Set(result.rows.map((r) => r.saleDate))].sort();
  const sum = totals(result.rows);
  const capture = await reportingTx(async (tx) => {
    // Two reads at once (schedule + "Read now", or two servers) must not both save the day.
    const [locked] = await tx.$queryRaw<{ last_hash: string | null }[]>`SELECT last_hash FROM report_sources WHERE id = ${source.id} FOR UPDATE`;
    if (locked?.last_hash === hash || (await tx.salesCapture.findFirst({ where: { sourceId: source.id, contentHash: hash }, select: { id: true } }))) return null;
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
  if (!capture) return { status: "SKIPPED", message: "Another read saved this sheet a moment ago.", rows: 0, dates: [] };
  await appendPlatformAudit({ action: "reporting.sales.captured", targetType: "sales_capture", targetId: capture.id, metadata: { source: source.id, rows: result.rows.length, dates, rejected: result.rejected } });
  return { status: "SAVED", message: `Saved ${result.rows.length} rows for ${dates.join(", ")}.`, rows: result.rows.length, dates };
}

function noteFor(result: { rejected: number; nonUsd: number; tooOld?: number }): string | null {
  const parts = [];
  if (result.tooOld) parts.push(`${result.tooOld} rows older than ${DAILY_MAX_AGE_DAYS} days not saved`);
  if (result.rejected) parts.push(`${result.rejected} rows skipped (number or date not readable)`);
  if (result.nonUsd) parts.push(`${result.nonUsd} rows not in USD`);
  return parts.length ? parts.join("; ") : null;
}

/**
 * The spreadsheet's tabs, in order. With the service account: the Sheets API. Without: the public "htmlview" page
 * of a sheet shared "anyone with the link can view".
 */
export async function listTabs(sheetId: string, fetchImpl: Fetch = fetch): Promise<TabRef[]> {
  const token = await googleToken(await loadConnection(), fetchImpl).catch(() => null);
  if (token) {
    const response = await fetchImpl(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}?fields=sheets.properties(title,sheetId)`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(30_000),
      cache: "no-store",
    });
    if (response.ok) {
      const body = (await response.json()) as { sheets?: { properties?: { title?: string; sheetId?: number } }[] };
      const tabs = (body.sheets ?? []).map((s) => ({ name: s.properties?.title ?? "", gid: s.properties?.sheetId == null ? null : String(s.properties.sheetId) })).filter((t) => t.name);
      if (!tabs.length) throw new Error("Google listed no tabs in this sheet.");
      return tabs;
    }
    if (response.status !== 403 && response.status !== 404) throw new Error(`Google Sheets error ${response.status} listing the tabs.`);
  }
  const response = await fetchImpl(`https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/htmlview`, {
    signal: AbortSignal.timeout(30_000),
    cache: "no-store",
    redirect: "follow",
  });
  const tabs = response.ok ? tabsFromHtmlview(await response.text()) : [];
  if (!tabs.length) {
    throw new Error(
      "The history sheet's tabs could not be listed. Set it to \"anyone with the link can view\", or add the Google service account (Track Record) and share the sheet with it. You can also type one tab name.",
    );
  }
  return tabs;
}

/**
 * Remove everything the history import saved (its rows and reads) and reset its progress. Days saved from the daily
 * sheet stay. Stops a running import: a step still in flight sees the new run state and saves nothing.
 */
export async function clearHistory(): Promise<{ rows: number; reads: number }> {
  return reportingTx(async (tx) => {
    await tx.$queryRaw`SELECT id FROM report_sources WHERE id = ${HISTORY_SOURCE} FOR UPDATE`;
    const old = await tx.salesCapture.findMany({ where: { sourceId: HISTORY_SOURCE }, select: { id: true } });
    let rows = 0;
    for (const capture of old) rows += (await tx.salesRecord.deleteMany({ where: { captureId: capture.id } })).count;
    await tx.salesCapture.deleteMany({ where: { sourceId: HISTORY_SOURCE } });
    await tx.reportSource.update({ where: { id: HISTORY_SOURCE }, data: { status: "IDLE", cursor: 0, progress: Prisma.DbNull, lastError: null } });
    return { rows, reads: old.length };
  });
}

/**
 * Start (or restart) the history import: lists every tab of every history sheet (or only the tab typed), and removes
 * the rows an earlier history import saved.
 */
export async function startHistoryImport(fetchImpl: Fetch = fetch): Promise<{ sheets: number; tabs: number }> {
  const source = await platformTx((tx) => tx.reportSource.findUniqueOrThrow({ where: { id: HISTORY_SOURCE } }));
  const sheetIds = source.sheets.length ? source.sheets : source.spreadsheetId ? [source.spreadsheetId] : [];
  if (!sheetIds.length) throw new Error("Paste the history sheet links and click Save sheet first.");
  const tabs: ImportTab[] = [];
  for (const [i, sheetId] of sheetIds.entries()) {
    let found: TabRef[];
    let listed = true;
    try {
      found = source.tab ? [{ name: source.tab, gid: null }] : await listTabs(sheetId, fetchImpl);
    } catch {
      // Tabs can only be listed with the service account or from the public page; else read the first tab.
      found = [{ name: "", gid: null }];
      listed = false;
    }
    for (const t of found) {
      const label = tabLabel(i + 1, sheetIds.length, t.name, found.length);
      tabs.push({ ...t, sheetId, label: listed ? label : `${label} (first tab only: tabs could not be listed)` });
    }
  }
  const progress = newProgress(tabs, randomUUID());
  await reportingTx(async (tx) => {
    const old = await tx.salesCapture.findMany({ where: { sourceId: HISTORY_SOURCE }, select: { id: true } });
    for (const capture of old) await tx.salesRecord.deleteMany({ where: { captureId: capture.id } });
    await tx.salesCapture.deleteMany({ where: { sourceId: HISTORY_SOURCE } });
    await tx.reportSource.update({ where: { id: HISTORY_SOURCE }, data: { status: "RUNNING", cursor: 2, lastError: null, progress } });
  });
  return { sheets: sheetIds.length, tabs: tabs.length };
}

/**
 * A tab's header row and rows `from`..`to`. Without the service account a tab exported as plain CSV is downloaded once
 * for both. A tab named but not exported (gviz) has its header read on its own: gviz guesses one type per column and
 * would blank a text header above numbers.
 */
async function readTabBlock(sheetId: string, tab: TabRef, from: number, to: number, fetchImpl: Fetch): Promise<{ headers: string[]; block: unknown[][] }> {
  const token = await googleToken(await loadConnection(), fetchImpl).catch(() => null);
  const exported = !token && (!tab.name || Boolean(tab.gid));
  if (!exported) {
    const headers = ((await readSheetRows(sheetId, tab.name, 1, 1, fetchImpl, { gid: tab.gid }))[0] ?? []).map(cellText);
    const block = await readSheetRows(sheetId, tab.name, from, to, fetchImpl, { keepBlank: true, gid: tab.gid });
    return { headers, block };
  }
  const rows = await readSheetRows(sheetId, tab.name, 1, to, fetchImpl, { keepBlank: true, gid: tab.gid });
  return { headers: (rows[0] ?? []).map(cellText), block: rows.slice(from - 1) };
}

const nonBlank = (row: unknown) => Array.isArray(row) && row.some((cell) => cellText(cell) !== "");

/** Warnings when every tab is read: tabs that share dates, tabs that look cut off by the export limit. */
function historyWarnings(progress: HistoryProgress): { text: string | null; overlaps: number; cutOff: number } {
  const shared = overlaps(progress.tabs);
  const cut = cutOff(progress.tabs);
  const warnings = [
    ...shared.map((o) => `"${o.a}" and "${o.b}" both have sales from ${o.from} to ${o.to}: if they are the same sales they are counted twice.`),
    ...cut.map((name) => `"${name}" has exactly 50,000 rows: it was probably cut off by the export limit.`),
  ];
  return { text: warnings.length ? warnings.join(" ") : null, overlaps: shared.length, cutOff: cut.length };
}

async function auditFinished(progress: HistoryProgress, warnings: { overlaps: number; cutOff: number }) {
  await appendPlatformAudit({
    action: "reporting.sales.history_imported",
    targetType: "report_source",
    targetId: HISTORY_SOURCE,
    metadata: { tabs: progress.tabs.length, rows: progress.tabs.reduce((n, t) => n + t.saved, 0), overlaps: warnings.overlaps, cutOff: warnings.cutOff },
  });
}

/**
 * Import history blocks until done or `budgetMs` runs out: each tab in turn, 25,000 rows at a time. Runs from the job
 * every few minutes while the import is RUNNING, so a long spreadsheet survives restarts.
 *
 * Each block is saved under a lock on the source row, and only if the run, tab and row are still the ones this step
 * read: a second job run, or a step left over from before a restart, changes nothing. The mapping is worked out per
 * tab and never saved here, so one tab's headers cannot overwrite the mapping staff chose.
 */
export async function stepHistoryImport(options: { budgetMs?: number; fetchImpl?: Fetch } = {}): Promise<{ status: string; rows: number; nextRow: number }> {
  const started = Date.now();
  const fetchImpl = options.fetchImpl ?? fetch;
  let imported = 0;
  for (;;) {
    const source = await platformTx((tx) => tx.reportSource.findUnique({ where: { id: HISTORY_SOURCE } }));
    if (!source || source.status !== "RUNNING") return { status: source?.status ?? "MISSING", rows: imported, nextRow: source?.cursor ?? 0 };
    // An import started before tabs were read (one sheet only) carries on as a single tab.
    const progress: HistoryProgress = readProgress(source.progress) ?? newProgress([{ name: source.tab, gid: null, sheetId: source.spreadsheetId, label: source.tab || "First tab" }]);
    const tab = progress.tabs[progress.index];
    const from = Math.max(2, source.cursor);
    const next = from + HISTORY_BLOCK;
    try {
      const fetched = tab ? await readTabBlock(tab.sheetId || source.spreadsheetId, tab, from, next - 1, fetchImpl) : null;
      const label = tab ? tab.label || tab.name || "first tab" : "";
      const headers = fetched?.headers ?? [];
      const block = fetched?.block ?? [];
      const mapping = effectiveMapping(source.mapping, headers);
      const missing = missingRequired(mapping);
      if (!mapping.saleDate) missing.push("Sale date");
      if (tab && missing.length && block.some(nonBlank)) throw new Error(`"${label}": map these columns on Reporting → Sources: ${missing.join(", ")}.`);
      const result = normalizeSheet(block, mapping, null, headers);
      const tabDone = !block.some(nonBlank);
      const outcome = await reportingTx(async (tx) => {
        const [locked] = await tx.$queryRaw<{ cursor: number; status: string; progress: unknown }[]>`SELECT cursor, status, progress FROM report_sources WHERE id = ${HISTORY_SOURCE} FOR UPDATE`;
        const current = readProgress(locked?.progress);
        if (!locked || locked.status !== "RUNNING" || Math.max(2, locked.cursor) !== from || (current?.index ?? 0) !== progress.index || current?.runId !== progress.runId) return "stale" as const;
        if (tab && !tabDone) {
          // The daily sheet wins for the dates it saved.
          const dailyDates = new Set((await tx.salesCapture.findMany({ where: { sourceId: DAILY_SOURCE }, select: { dates: true } })).flatMap((c) => c.dates));
          const rows = result.rows.filter((r) => !dailyDates.has(r.saleDate));
          const sum = totals(rows);
          const savedDays = rows.map((r) => r.saleDate).sort();
          const capture = await tx.salesCapture.create({
            data: {
              sourceId: HISTORY_SOURCE,
              dates: savedDays.length ? [savedDays[0]!, savedDays[savedDays.length - 1]!] : [],
              rowCount: rows.length,
              orders: sum.orders,
              revenueCents: BigInt(sum.revenueCents),
              contentHash: contentHash(block),
              trigger: "import",
              note: [`"${label}" rows ${from}–${next - 1}`, noteFor(result)].filter(Boolean).join("; "),
            },
          });
          for (let i = 0; i < rows.length; i += 1000) {
            await tx.salesRecord.createMany({ data: rows.slice(i, i + 1000).map((row) => toRecord(row, capture.id)) });
          }
          imported += rows.length;
          // The tab's own dates (daily-owned days included) are what the overlap check compares.
          const days = result.rows.map((r) => r.saleDate).sort();
          tab.sheetRows += block.filter(nonBlank).length;
          tab.saved += rows.length;
          if (days.length && (!tab.first || days[0]! < tab.first)) tab.first = days[0]!;
          if (days.length && (!tab.last || days[days.length - 1]! > tab.last)) tab.last = days[days.length - 1]!;
          await tx.reportSource.update({
            where: { id: HISTORY_SOURCE },
            // The first tab's header row is kept for the mapping screen when none was read yet.
            data: { ...(source.headers.length ? {} : { headers }), cursor: next, progress, lastSyncAt: new Date(), lastError: null },
          });
          return "saved" as const;
        }
        if (tab) {
          tab.done = true;
          progress.index += 1;
        }
        if (progress.index < progress.tabs.length) {
          await tx.reportSource.update({ where: { id: HISTORY_SOURCE }, data: { cursor: 2, progress, lastSyncAt: new Date(), lastError: null } });
          return "next" as const;
        }
        // Every tab read: finish here, under the same lock, so it happens once.
        const warnings = historyWarnings(progress);
        await tx.reportSource.update({ where: { id: HISTORY_SOURCE }, data: { status: "OK", cursor: 2, progress, lastSyncAt: new Date(), lastError: warnings.text } });
        return warnings;
      });
      if (typeof outcome === "object") {
        await auditFinished(progress, outcome);
        return { status: "OK", rows: imported, nextRow: 2 };
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "The history sheet could not be read.";
      await failSource(HISTORY_SOURCE, message);
      await appendPlatformAudit({ action: "reporting.history.failed", targetType: "report_source", targetId: HISTORY_SOURCE, metadata: { tab: progress.index, row: source.cursor } });
      return { status: "FAILED", rows: imported, nextRow: source.cursor };
    }
    if (Date.now() - started > (options.budgetMs ?? 4 * 60_000)) {
      const source = await platformTx((tx) => tx.reportSource.findUnique({ where: { id: HISTORY_SOURCE } }));
      return { status: source?.status ?? "RUNNING", rows: imported, nextRow: source?.cursor ?? 0 };
    }
  }
}

/** The unmapped sheet columns that hold the mail month on rows saved before it was read ("Dec 2021"). */
const MAIL_MONTH_KEYS = ["Month(Promo Mail Date)", "Promo Mail Date", "Monthly mail date", "Monthly Mail Date"];

/**
 * Rows saved before the mail month was mapped kept it with their unmapped columns (extra). Copy it to mail_date as the
 * 1st of that month, in batches, so a large table is never held in one long update. Only values like "Dec 2021" are
 * read; anything else stays empty.
 */
export async function backfillMailDates(options: { budgetMs?: number; batch?: number } = {}): Promise<{ updated: number; batches: number }> {
  const started = Date.now();
  const batch = options.batch ?? 50_000;
  let updated = 0;
  let batches = 0;
  for (const key of MAIL_MONTH_KEYS) {
    for (;;) {
      const count = await reportingTx((tx) =>
        tx.$executeRawUnsafe(
          `UPDATE sales_records SET mail_date = to_date(extra->>$1, 'Mon YYYY')
           WHERE id IN (
             SELECT id FROM sales_records
             WHERE mail_date IS NULL AND extra ? $1
               AND extra->>$1 ~* '^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec) [0-9]{4}$'
             LIMIT $2
           )`,
          key,
          batch,
        ),
      );
      updated += count;
      batches += 1;
      if (count < batch || Date.now() - started > (options.budgetMs ?? 4 * 60_000)) break;
    }
    if (Date.now() - started > (options.budgetMs ?? 4 * 60_000)) break;
  }
  return { updated, batches };
}
