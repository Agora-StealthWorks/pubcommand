/**
 * Live portfolios: Portfolio Manager portfolios that follow a publication's Track Record source (the shared
 * Airtable or its Google Sheet). Positions are copied from the publication's stored trades (track_record_trades)
 * after every Track Record sync, and when the portfolio is linked. People can close, update and add positions;
 * those changes stay in PubCommand unless the platform-wide write-back switch is on (console → Track Record), and
 * the sync never overwrites a position a person changed. Pure planning lives in modules/performance/live.ts.
 */
import { rawPrisma, tenantDb, withOrgContext } from "@pubcommand/db";
import { getEditors } from "@/features/pubsetup/read";
import { planLiveSync, sourcePortfolios, tradesForPortfolio, type LiveTrade } from "../../../../../modules/performance/live";
import { SOURCE_LABELS } from "./record/data";

export type LiveSyncResult = { ok: boolean; message: string; created: number; updated: number; removed: number; skipped: number; keptEdited: number };

type EditorResolver = ((name: string | null) => string | null) & { unmatched: Set<string> };

/**
 * Editor names in the source → Publication Setup editor ids. Exact name or slug. An unknown or ambiguous name credits
 * nobody (never a new editor) and is collected in `unmatched` so the sync message can name it for review.
 */
async function editorResolver(organizationId: string, brandId: string): Promise<EditorResolver> {
  const editors = await getEditors(organizationId, brandId);
  const byKey = new Map<string, string | null>();
  for (const editor of editors) {
    for (const key of new Set([editor.name.trim().toLowerCase(), editor.slug.toLowerCase()])) {
      if (!key) continue;
      byKey.set(key, byKey.has(key) && byKey.get(key) !== editor.id ? null : editor.id);
    }
  }
  const unmatched = new Set<string>();
  const resolve = ((name: string | null) => {
    if (!name?.trim()) return null;
    const id = byKey.get(name.trim().toLowerCase()) ?? null;
    if (!id) unmatched.add(name.trim());
    return id;
  }) as EditorResolver;
  resolve.unmatched = unmatched;
  return resolve;
}

/** Re-copy one Live portfolio's positions from its publication's stored trades. */
export async function syncLivePortfolio(organizationId: string, portfolioId: string): Promise<LiveSyncResult> {
  const db = tenantDb(organizationId);
  const portfolio = await db.trackPortfolio.findFirst({ where: { id: portfolioId, deletedAt: null, kind: "LIVE" } });
  const empty = { created: 0, updated: 0, removed: 0, skipped: 0, keptEdited: 0 };
  if (!portfolio) return { ok: false, message: "That Live portfolio no longer exists.", ...empty };
  const finish = async (result: LiveSyncResult) => {
    await db.trackPortfolio.updateMany({ where: { id: portfolio.id }, data: { lastSyncAt: new Date(), lastSyncMessage: result.message.slice(0, 500) } });
    return result;
  };
  const service = portfolio.serviceId ? await db.trackRecordService.findFirst({ where: { id: portfolio.serviceId, brandId: portfolio.brandId } }) : null;
  if (!service || service.source === "NONE") return finish({ ok: false, message: "Its publication is no longer tracked in Track Record → Settings. Positions were kept.", ...empty });
  if (service.lastSyncOk === false) return finish({ ok: false, message: `The last Track Record sync failed (${service.lastSyncMessage ?? "no reason given"}). Positions were kept.`, ...empty });

  const trades = await db.trackRecordTrade.findMany({ where: { serviceId: service.id } });
  const followed = tradesForPortfolio(trades as LiveTrade[], portfolio.sourcePortfolio);
  const existing = await db.trackPosition.findMany({
    where: { portfolioId: portfolio.id, sourceKey: { not: null } },
    select: {
      id: true, sourceKey: true, editedAt: true, deletedAt: true, symbol: true, name: true, assetType: true, direction: true, optionRight: true, strike: true,
      expiry: true, priceSymbol: true, entryDate: true, entryPrice: true, exitDate: true, exitPrice: true, status: true, weight: true, notes: true, editorId: true,
    },
  });
  const editors = await editorResolver(organizationId, portfolio.brandId);
  const plan = planLiveSync(followed, existing as never, editors);

  for (const change of plan.rekey) await db.trackPosition.updateMany({ where: { id: change.id }, data: { sourceKey: change.sourceKey } });
  if (plan.create.length) {
    const rows = plan.create.map((data) => ({ ...data, organizationId, brandId: portfolio.brandId, portfolioId: portfolio.id }));
    await withOrgContext(rawPrisma(), organizationId, async (tx) => {
      for (let i = 0; i < rows.length; i += 500) await tx.trackPosition.createMany({ data: rows.slice(i, i + 500), skipDuplicates: true });
    });
  }
  for (const change of plan.update) {
    // The guard on edited_at keeps a person's change made while this sync ran.
    await db.trackPosition.updateMany({ where: { id: change.id, editedAt: null, deletedAt: null }, data: { ...change.data, peakCheckedAt: null } });
  }
  // Deleted for good (nobody changed them), so the trade can come back if it reappears in the source. Positions a
  // person deletes are only hidden (deleted_at) and stay deleted.
  if (plan.remove.length) {
    await withOrgContext(rawPrisma(), organizationId, (tx) => tx.trackPosition.deleteMany({ where: { id: { in: plan.remove }, portfolioId: portfolio.id, editedAt: null, deletedAt: null, fillCount: 0 } }));
  }

  const parts = [`${followed.length} source trades`];
  if (plan.create.length) parts.push(`${plan.create.length} added`);
  if (plan.update.length) parts.push(`${plan.update.length} updated`);
  if (plan.remove.length) parts.push(`${plan.remove.length} removed`);
  if (plan.keptEdited) parts.push(`${plan.keptEdited} changed in PubCommand and kept`);
  if (plan.skipped.length) parts.push(`${plan.skipped.length} could not be read (no price or return)`);
  if (editors.unmatched.size) parts.push(`editor not found in Publication Setup: ${[...editors.unmatched].slice(0, 5).join(", ")}`);
  return finish({
    ok: true,
    message: `${parts.join(", ")}.`,
    created: plan.create.length,
    updated: plan.update.length,
    removed: plan.remove.length,
    skipped: plan.skipped.length,
    keptEdited: plan.keptEdited,
  });
}

/** After a publication's Track Record sync: refresh every Live portfolio that follows it. Never throws. */
export async function syncLivePortfoliosForService(organizationId: string, serviceId: string): Promise<void> {
  try {
    const portfolios = await tenantDb(organizationId).trackPortfolio.findMany({ where: { serviceId, kind: "LIVE", deletedAt: null }, select: { id: true } });
    for (const p of portfolios) await syncLivePortfolio(organizationId, p.id);
  } catch (error) {
    console.error("[trackrecord] live portfolio sync failed", error);
  }
}

export type LiveSourceOption = {
  serviceId: string;
  publicationName: string;
  publicationCode: string;
  source: string;
  sourceLabel: string;
  trades: number;
  portfolios: { name: string; trades: number; linkedPortfolioId: string | null }[];
  /** A Live portfolio that follows the whole publication. */
  wholeLinkedPortfolioId: string | null;
};

/**
 * Every tracked publication of the brand (or only `serviceId`) with the portfolios in its source, and which are
 * already in Portfolio Manager. Trades are counted in the database, not loaded.
 */
export async function liveSourceOptions(organizationId: string, brandId: string, serviceId?: string): Promise<LiveSourceOption[]> {
  const db = tenantDb(organizationId);
  const services = await db.trackRecordService.findMany({ where: { brandId, source: { not: "NONE" }, ...(serviceId ? { id: serviceId } : {}) } });
  if (!services.length) return [];
  const [publications, trades, linked] = await Promise.all([
    db.calendarPublication.findMany({ where: { id: { in: services.map((s) => s.publicationId) } }, select: { id: true, name: true, code: true, sortOrder: true } }),
    withOrgContext(rawPrisma(), organizationId, (tx) =>
      tx.trackRecordTrade.groupBy({ by: ["serviceId", "portfolio"], where: { organizationId, serviceId: { in: services.map((s) => s.id) } }, _count: { _all: true } }),
    ).then((rows) => rows.map((r) => ({ serviceId: r.serviceId, portfolio: r.portfolio, count: r._count._all }))),
    db.trackPortfolio.findMany({ where: { brandId, kind: "LIVE", deletedAt: null, serviceId: { not: null } }, select: { id: true, serviceId: true, sourcePortfolio: true } }),
  ]);
  const pubs = new Map(publications.map((p) => [p.id, p]));
  return services
    .filter((s) => pubs.has(s.publicationId))
    .map((service) => {
      const mine = trades.filter((t) => t.serviceId === service.id);
      const links = linked.filter((l) => l.serviceId === service.id);
      const linkFor = (name: string) => links.find((l) => (l.sourcePortfolio ?? "").toLowerCase() === name.toLowerCase())?.id ?? null;
      const pub = pubs.get(service.publicationId)!;
      return {
        serviceId: service.id,
        publicationName: pub.name,
        publicationCode: pub.code,
        source: service.source,
        sourceLabel: SOURCE_LABELS[service.source] ?? service.source,
        trades: mine.reduce((sum, t) => sum + t.count, 0),
        portfolios: sourcePortfolios(mine).map((p) => ({ ...p, linkedPortfolioId: linkFor(p.name) })),
        wholeLinkedPortfolioId: links.find((l) => !l.sourcePortfolio)?.id ?? null,
        sort: pubs.get(service.publicationId)!.sortOrder,
      };
    })
    .sort((a, b) => a.sort - b.sort || a.publicationName.localeCompare(b.publicationName))
    .map(({ sort: _sort, ...rest }) => rest);
}

/** The platform-wide switch for sending Live portfolio changes back to Airtable / Google Sheets (off by default). */
export async function writeBackEnabled(): Promise<boolean> {
  const row = await rawPrisma().trackRecordConnection.findUnique({ where: { id: "default" }, select: { writeBackEnabled: true } });
  return row?.writeBackEnabled === true;
}
