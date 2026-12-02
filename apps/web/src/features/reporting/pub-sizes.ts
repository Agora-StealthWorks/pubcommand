/**
 * Reporting → Publication size. The daily "Current List Sizes" sheet gives each pub code's active unique customers.
 * A job reads it once each morning (7:30 AM Eastern, retried at 8:30 and 9:30 until today is saved) and saves a day
 * when the sheet shows new sizes; a read that matches the last day saved changes nothing. "Read now" can read again
 * later the same day, and a change then replaces that day. Growth
 * over 1, 7, 30 and 365 days builds up from the first day saved. Names, publication type, brand and publisher come from the Publications
 * registry by pub code (one record per publication); the sheet's text is kept only for codes not in the registry.
 */
import { appendPlatformAudit, platformTx } from "@pubcommand/db";
import { reportingTx } from "./db";
import { cellText, headerKey, nyDate, parseCount } from "./fields";
import { readSheetRows } from "./sync";
import { typeLabel } from "../publication-types/core";
import { readPublicationTypes } from "../publication-types/store";

export const PUB_SIZES_SOURCE = "pub_sizes";
const COLUMNS = {
  name: ["itemlist", "item", "list", "publication", "publicationname"],
  code: ["itemcode", "pubcode", "code"],
  type: ["publicationtype", "pubtype", "type"],
  publisher: ["publisher"],
  owner: ["owningorg", "owner"],
  size: ["activeuniquecustomers", "listsize", "size", "customers", "activecustomers"],
} as const;

export type SizeRow = { code: string; size: number; sheet: { name: string; type: string; publisher: string; owner: string } };

/** Sheet cells → one row per pub code (the first row of a code wins; blank and unreadable rows are skipped). */
export function parseSizeSheet(values: unknown[][]): { rows: SizeRow[]; missing: string[] } {
  const headers = (values[0] ?? []).map((h) => headerKey(cellText(h)));
  const col = (keys: readonly string[]) => headers.findIndex((h) => keys.includes(h));
  const index = { name: col(COLUMNS.name), code: col(COLUMNS.code), type: col(COLUMNS.type), publisher: col(COLUMNS.publisher), owner: col(COLUMNS.owner), size: col(COLUMNS.size) };
  const missing = [index.code < 0 ? "Item Code" : null, index.size < 0 ? "Active Unique Customers" : null].filter((m): m is string => Boolean(m));
  if (missing.length) return { rows: [], missing };
  const seen = new Set<string>();
  const rows: SizeRow[] = [];
  for (const cells of values.slice(1)) {
    const get = (i: number) => (i < 0 ? "" : cellText(cells?.[i]));
    const code = get(index.code).toUpperCase();
    const size = parseCount(cells?.[index.size]);
    if (!code || size == null || seen.has(code) || /^(grand\s*)?totals?:?$/i.test(code)) continue;
    seen.add(code);
    rows.push({ code, size, sheet: { name: get(index.name), type: get(index.type), publisher: get(index.publisher), owner: get(index.owner) } });
  }
  return { rows, missing };
}

/** Read the sheet and save today's sizes (New York date). An empty sheet changes nothing. */
export async function capturePubSizes(options: { now?: Date; fetchImpl?: typeof fetch; trigger?: string; oncePerDay?: boolean } = {}): Promise<{ status: "SAVED" | "SKIPPED" | "FAILED"; message: string; rows: number; date: string }> {
  const now = options.now ?? new Date();
  const date = nyDate(now);
  // The daily job (7:30 AM Eastern, retried 8:30 and 9:30) saves one day per day: once today is saved, its retries
  // stop. "Read now" (manual) always reads.
  if (options.oncePerDay) {
    const saved = await platformTx((tx) => tx.pubSizeSnapshot.findFirst({ where: { snapDate: new Date(`${date}T00:00:00.000Z`) }, select: { id: true } }));
    if (saved) return { status: "SKIPPED", message: `Today's list sizes (${date}) are already saved.`, rows: 0, date };
  }
  const source = await platformTx((tx) => tx.reportSource.findUnique({ where: { id: PUB_SIZES_SOURCE } }));
  if (!source?.enabled || !source.spreadsheetId) return { status: "SKIPPED", message: "No publication size sheet yet: paste its link on Reporting → Sources.", rows: 0, date };
  let values: unknown[][];
  try {
    values = await readSheetRows(source.spreadsheetId, source.tab, 1, 20_000, options.fetchImpl);
  } catch (error) {
    const message = error instanceof Error ? error.message : "The sheet could not be read.";
    await platformTx((tx) => tx.reportSource.update({ where: { id: PUB_SIZES_SOURCE }, data: { status: "FAILED", lastError: message, lastSyncAt: now } }));
    return { status: "FAILED", message, rows: 0, date };
  }
  const { rows, missing } = parseSizeSheet(values);
  if (missing.length) {
    const message = `The sheet has no ${missing.join(" or ")} column.`;
    await platformTx((tx) => tx.reportSource.update({ where: { id: PUB_SIZES_SOURCE }, data: { status: "FAILED", lastError: message, lastSyncAt: now, headers: (values[0] ?? []).map(cellText) } }));
    return { status: "FAILED", message, rows: 0, date };
  }
  if (!rows.length) return { status: "SKIPPED", message: "The sheet is empty right now. Nothing changed.", rows: 0, date };
  const day = new Date(`${date}T00:00:00.000Z`);
  // A day is the day the sheet showed its sizes. Agora refreshes the sheet once each morning; until then it still
  // shows yesterday's sizes, which must not be saved again under today's date (that made 1-day growth 0). So:
  // unchanged since the last day saved → nothing to save; changed → save (or, later the same day, replace) today.
  const last = await platformTx(async (tx) => {
    const latest = await tx.pubSizeSnapshot.findFirst({ where: { snapDate: { lte: day } }, orderBy: { snapDate: "desc" }, select: { snapDate: true } });
    if (!latest) return null;
    const saved = await tx.pubSizeSnapshot.findMany({ where: { snapDate: latest.snapDate }, select: { itemCode: true, size: true } });
    return { date: latest.snapDate.toISOString().slice(0, 10), sizes: new Map(saved.map((r) => [r.itemCode, r.size])) };
  });
  if (last && sameSizes(rows, last.sizes)) {
    await platformTx((tx) => tx.reportSource.update({ where: { id: PUB_SIZES_SOURCE }, data: { status: "OK", lastError: null, lastSyncAt: now } }));
    const message = last.date === date ? `The sheet has not changed since this morning's save (${date}).` : `The sheet still shows the sizes saved for ${last.date}: it has not been refreshed yet today.`;
    return { status: "SKIPPED", message, rows: 0, date };
  }
  await reportingTx(async (tx) => {
    await tx.pubSizeSnapshot.deleteMany({ where: { snapDate: day } });
    await tx.pubSizeSnapshot.createMany({ data: rows.map((r) => ({ snapDate: day, itemCode: r.code, size: r.size, sheetRow: r.sheet })) });
    await tx.reportSource.update({ where: { id: PUB_SIZES_SOURCE }, data: { status: "OK", lastError: null, lastSyncAt: now, headers: (values[0] ?? []).map(cellText) } });
  });
  if (options.trigger === "manual") await appendPlatformAudit({ action: "reporting.pub_sizes.captured", targetType: "report_source", targetId: PUB_SIZES_SOURCE, metadata: { rows: rows.length, date } });
  return { status: "SAVED", message: `Saved ${rows.length} list sizes for ${date}.`, rows: rows.length, date };
}

/** The sheet's sizes are exactly the sizes saved for a day (same codes, same numbers). */
export function sameSizes(rows: readonly SizeRow[], saved: ReadonlyMap<string, number>): boolean {
  return rows.length === saved.size && rows.every((r) => saved.get(r.code) === r.size);
}

export type Growth = { change: number; pct: number | null } | null;
export type PubSizeRow = {
  code: string;
  size: number;
  /** The registry publication, when the code is in the registry. */
  publication: { id: string; name: string; funnel: string | null; /** The publication type's name (publication types list). */ typeLabel: string; brand: string | null; publisher: string } | null;
  sheet: { name: string; type: string; publisher: string; owner: string };
  growth: { d1: Growth; d7: Growth; d30: Growth; d365: Growth };
};

type Raw = {
  item_code: string;
  size: number;
  sheet_row: Record<string, string> | null;
  pub_id: string | null;
  pub_name: string | null;
  funnel: string | null;
  brand: string | null;
  publisher: string | null;
  d1: number | null;
  d7: number | null;
  d30: number | null;
  d365: number | null;
};

const growth = (now: number, then: number | null): Growth => (then == null ? null : { change: now - then, pct: then > 0 ? Math.round(((now - then) / then) * 1000) / 10 : null });

/** Every pub code on the latest day saved, its registry record, and its growth against the latest size on or before 1, 7, 30 and 365 days earlier. */
export async function pubSizeReport(options: { orgId?: string | null } = {}): Promise<{ date: string | null; rows: PubSizeRow[] }> {
  // orgId: only the pub codes of registry publications of a publisher (or publication) linked to that organization,
  // the same join as the Promo Analyzer's results (the Reporting app's "Org only"). Null: every code.
  const orgId = options.orgId ?? null;
  return platformTx(async (tx) => {
    const [latest] = await tx.$queryRaw<{ d: Date | null }[]>`SELECT MAX(snap_date) AS d FROM pub_size_snapshots`;
    if (!latest?.d) return { date: null, rows: [] };
    const date = latest.d.toISOString().slice(0, 10);
    const types = await readPublicationTypes(tx);
    const rows = await tx.$queryRawUnsafe<Raw[]>(
      `SELECT s.item_code, s.size, s.sheet_row,
              p.id AS pub_id, p.name AS pub_name, p.funnel, b.name AS brand, pb.name AS publisher,
              (SELECT size FROM pub_size_snapshots o WHERE o.item_code = s.item_code AND o.snap_date <= $1::date - 1 ORDER BY o.snap_date DESC LIMIT 1) AS d1,
              (SELECT size FROM pub_size_snapshots o WHERE o.item_code = s.item_code AND o.snap_date <= $1::date - 7 ORDER BY o.snap_date DESC LIMIT 1) AS d7,
              (SELECT size FROM pub_size_snapshots o WHERE o.item_code = s.item_code AND o.snap_date <= $1::date - 30 ORDER BY o.snap_date DESC LIMIT 1) AS d30,
              (SELECT size FROM pub_size_snapshots o WHERE o.item_code = s.item_code AND o.snap_date <= $1::date - 365 ORDER BY o.snap_date DESC LIMIT 1) AS d365
       FROM pub_size_snapshots s
       LEFT JOIN LATERAL (
         SELECT id, name, funnel, brand_id, publisher_id FROM ispy_publications
         WHERE deleted_at IS NULL AND upper(code) = s.item_code ORDER BY created_at LIMIT 1
       ) p ON true
       LEFT JOIN ispy_brands b ON b.id = p.brand_id
       LEFT JOIN ispy_publishers pb ON pb.id = p.publisher_id
       WHERE s.snap_date = $1::date
         AND ($2::uuid IS NULL OR s.item_code IN (
           SELECT pub.code FROM ispy_publications pub
           JOIN ispy_publishers pp ON pp.id = pub.publisher_id AND pp.deleted_at IS NULL
           WHERE pub.deleted_at IS NULL AND pub.code IS NOT NULL AND pub.code <> ''
             AND (pub.linked_organization_id = $2::uuid OR pp.linked_organization_id = $2::uuid)))
       ORDER BY s.size DESC, s.item_code`,
      date,
      orgId,
    );
    return {
      date,
      rows: rows.map((r) => ({
        code: r.item_code,
        size: r.size,
        publication: r.pub_id ? { id: r.pub_id, name: r.pub_name ?? r.item_code, funnel: r.funnel, typeLabel: typeLabel(types, r.funnel), brand: r.brand, publisher: r.publisher ?? "" } : null,
        sheet: { name: r.sheet_row?.name ?? "", type: r.sheet_row?.type ?? "", publisher: r.sheet_row?.publisher ?? "", owner: r.sheet_row?.owner ?? "" },
        growth: { d1: growth(r.size, r.d1), d7: growth(r.size, r.d7), d30: growth(r.size, r.d30), d365: growth(r.size, r.d365) },
      })),
    };
  });
}

/** The latest saved list size of a pub code (for the publication profile), or null. */
export async function latestPubSize(code: string | null | undefined): Promise<{ size: number; date: string } | null> {
  if (!code) return null;
  const row = await platformTx((tx) => tx.pubSizeSnapshot.findFirst({ where: { itemCode: code.toUpperCase() }, orderBy: { snapDate: "desc" }, select: { size: true, snapDate: true } }));
  return row ? { size: row.size, date: row.snapDate.toISOString().slice(0, 10) } : null;
}

/**
 * The latest list size of a Publication Setup record (the organization wiki): read by the pub code of the registry
 * publication linked to it (the one record), or the record's own code when none is linked yet.
 */
export async function pubSizeForSetupRecord(calendarPublicationId: string, ownCode: string | null): Promise<{ size: number; date: string; code: string } | null> {
  const linked = await platformTx((tx) => tx.ispyPublication.findFirst({ where: { linkedCalendarPublicationId: calendarPublicationId, deletedAt: null }, select: { code: true } }));
  const code = linked?.code ?? ownCode;
  const size = await latestPubSize(code);
  return size && code ? { ...size, code: code.toUpperCase() } : null;
}
