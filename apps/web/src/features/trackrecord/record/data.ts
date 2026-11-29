/** Reads for the publication track-record pages (home, publication page, settings, Wiki, console). */
import { tenantDb } from "@pubcommand/db";
import { isoDate } from "@pubcommand/market";
import { market } from "@/features/charts/market";
import { marketChanges, shiftDays, todayNY, type StatInput } from "../../../../../../modules/performance/record-stats";
import { marketConnected } from "../prices";
import { serviceTabs, type ServiceRow } from "./sync";

export type TradeRow = Awaited<ReturnType<ReturnType<typeof tenantDb>["trackRecordTrade"]["findMany"]>>[number];
export type PublicationLite = { id: string; code: string; name: string; slug: string | null; active: boolean; status: string; brandId: string };
export type ServiceEntry = { publication: PublicationLite; service: ServiceRow | null };

export const KIND_LABELS: Record<string, string> = { TRADING: "Trading", HYBRID: "Trading & investing", INVESTING: "Long-term" };
export const KIND_ORDER = ["TRADING", "HYBRID", "INVESTING"] as const;
export const SOURCE_LABELS: Record<string, string> = { AIRTABLE: "Airtable", GSHEET: "Google Sheet", NONE: "Not tracked" };

/** Every publication of a brand (from Publication Setup) with its Track Record settings, if any. */
export async function brandServices(organizationId: string, brandId: string, options: { includeInactive?: boolean } = {}): Promise<ServiceEntry[]> {
  const db = tenantDb(organizationId);
  const [publications, services] = await Promise.all([
    db.calendarPublication.findMany({
      where: { brandId, ...(options.includeInactive ? {} : { active: true }) },
      select: { id: true, code: true, name: true, slug: true, active: true, status: true, brandId: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    }),
    db.trackRecordService.findMany({ where: { brandId } }),
  ]);
  const byPublication = new Map(services.map((s) => [s.publicationId, s]));
  return publications.map((publication) => ({ publication, service: byPublication.get(publication.id) ?? null }));
}

/** Publications that have a source and show on the home page, in Trading → Hybrid → Long-term order. */
export function trackedEntries(entries: readonly ServiceEntry[]): (ServiceEntry & { service: ServiceRow })[] {
  return entries
    .filter((e): e is ServiceEntry & { service: ServiceRow } => !!e.service && e.service.source !== "NONE")
    .sort((a, b) => KIND_ORDER.indexOf(a.service.kind as never) - KIND_ORDER.indexOf(b.service.kind as never));
}

export async function tradesFor(organizationId: string, serviceIds: readonly string[]): Promise<Map<string, TradeRow[]>> {
  const out = new Map<string, TradeRow[]>(serviceIds.map((id) => [id, []]));
  if (!serviceIds.length) return out;
  const rows = await tenantDb(organizationId).trackRecordTrade.findMany({ where: { serviceId: { in: [...serviceIds] } }, orderBy: [{ closeDate: "desc" }, { openDate: "desc" }] });
  for (const row of rows) out.get(row.serviceId)?.push(row);
  return out;
}

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

export function statInput(t: TradeRow): StatInput {
  return {
    returnPct: t.returnPct,
    weight: t.weight,
    holdDays: t.holdDays,
    openDate: day(t.openDate)!,
    closeDate: day(t.closeDate),
    status: t.status,
    name: t.name,
    symbol: t.symbol,
    editor: t.editor,
    portfolio: t.portfolio,
    benchReturnPct: t.benchReturnPct,
  };
}

/** Trades that count in the publication's headline numbers (tabs marked out of the headline are left out). */
export function headlineTrades(service: ServiceRow, trades: readonly TradeRow[]): TradeRow[] {
  const excluded = new Set(serviceTabs(service).filter((t) => !t.inHeadline).map((t) => t.tab));
  return excluded.size ? trades.filter((t) => !excluded.has(t.tab)) : [...trades];
}

export type StripRow = { ticker: string; label: string; last: number | null; week: number | null; month: number | null; year: number | null };

/** S&P 500, Nasdaq 100 and Russell 2000 (by their ETFs): last close and week, month and year-to-date change. */
export async function marketStrip(today: string = todayNY()): Promise<StripRow[] | null> {
  if (!marketConnected()) return null;
  const from = shiftDays(`${today.slice(0, 4)}-01-01`, -10);
  const rows = await Promise.all(
    [
      { ticker: "SPY", label: "S&P 500" },
      { ticker: "QQQ", label: "Nasdaq 100" },
      { ticker: "IWM", label: "Russell 2000" },
    ].map(async (item) => {
      try {
        const series = await market().dailyBars(item.ticker, from, today);
        const bars = series.bars.map((b) => ({ date: isoDate(b.t), close: b.c }));
        return { ...item, ...marketChanges(bars, today) };
      } catch {
        return { ...item, last: null, week: null, month: null, year: null };
      }
    }),
  );
  return rows;
}

export function pct(value: number | null | undefined, digits = 1): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return `${(value * 100).toFixed(digits)}%`;
}

export function signedPct(value: number | null | undefined, digits = 1): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return `${value > 0 ? "+" : ""}${(value * 100).toFixed(digits)}%`;
}

export function toneClass(value: number | null | undefined): string {
  if (value == null) return "text-ink";
  return value > 0 ? "text-[#067647]" : value < 0 ? "text-[#b42318]" : "text-ink";
}

export function formatDay(d: Date | string | null): string {
  if (!d) return "—";
  const iso = typeof d === "string" ? d : d.toISOString().slice(0, 10);
  const [y, m, dd] = iso.split("-");
  return `${Number(m)}/${Number(dd)}/${y!.slice(2)}`;
}
