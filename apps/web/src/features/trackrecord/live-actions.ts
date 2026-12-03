"use server";

import { tenantDb } from "@pubcommand/db";
import { redirect } from "next/navigation";
import { trackAccess, type TrackScope } from "./context";
import { liveSourceOptions, syncLivePortfolio } from "./live";
import { auditTrack, getPortfolio, listPortfolios } from "./server";

const UUID = /^[0-9a-f-]{36}$/i;

function text(formData: FormData, key: string, max = 300): string {
  return String(formData.get(key) ?? "").trim().slice(0, max);
}

function go(path: string, message?: { error?: string; notice?: string }): never {
  const query = message?.error ? `?error=${encodeURIComponent(message.error)}` : message?.notice ? `?notice=${encodeURIComponent(message.notice)}` : "";
  redirect(`${path}${path.includes("?") && query ? query.replace("?", "&") : query}`);
}

async function access(permission: "performance.write" | "performance.positions.edit", back = "/performance/portfolios"): Promise<TrackScope> {
  const result = await trackAccess(permission);
  if (!result.ok) go(back, { error: result.error });
  return result.scope;
}

/** A name not used by another portfolio of the brand ("Name", "Name (2)", …). */
function freeName(wanted: string, taken: Set<string>): string {
  let name = wanted.slice(0, 120);
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${wanted.slice(0, 112)} (${n})`;
  taken.add(name.toLowerCase());
  return name;
}

async function createLive(scope: TrackScope, serviceId: string, sourcePortfolio: string | null, name: string, taken: Set<string>): Promise<string> {
  const portfolio = await tenantDb(scope.organizationId).trackPortfolio.create({
    data: {
      organizationId: scope.organizationId,
      brandId: scope.brandId,
      name: freeName(name, taken),
      kind: "LIVE",
      serviceId,
      sourcePortfolio,
      createdById: scope.actorId,
    },
  });
  await auditTrack(scope, "trackrecord.portfolio.created", "track_portfolio", portfolio.id, { kind: "LIVE" });
  await syncLivePortfolio(scope.organizationId, portfolio.id);
  return portfolio.id;
}

/** Add one Live portfolio: a publication's whole record, or one portfolio from its source. Value "<serviceId>|<portfolio>". */
export async function createLivePortfolio(formData: FormData) {
  const scope = await access("performance.write");
  const [serviceId = "", ...rest] = text(formData, "source", 400).split("|");
  const sourcePortfolio = rest.join("|").trim() || null;
  if (!UUID.test(serviceId)) go("/performance/portfolios", { error: "Pick the publication (and portfolio) to follow." });
  const options = await liveSourceOptions(scope.organizationId, scope.brandId);
  const option = options.find((o) => o.serviceId === serviceId);
  if (!option) go("/performance/portfolios", { error: "That publication is not tracked in Track Record → Settings." });
  if (sourcePortfolio && !option.portfolios.some((p) => p.name.toLowerCase() === sourcePortfolio.toLowerCase())) {
    go("/performance/portfolios", { error: `${option.publicationName} has no portfolio called ${sourcePortfolio} in its source.` });
  }
  const already = sourcePortfolio ? option.portfolios.find((p) => p.name.toLowerCase() === sourcePortfolio.toLowerCase())?.linkedPortfolioId : option.wholeLinkedPortfolioId;
  if (already) go(`/performance/${already}`, { notice: "This one is already in Portfolio Manager." });
  const taken = new Set((await listPortfolios(scope)).map((p) => p.name.toLowerCase()));
  const name = text(formData, "name", 120) || (sourcePortfolio ? `${option.publicationName} · ${sourcePortfolio}` : option.publicationName);
  const id = await createLive(scope, serviceId, sourcePortfolio, name, taken);
  go(`/performance/${id}`, { notice: "Live portfolio added. Its positions come from Track Record and refresh every hour." });
}

/** Add every source portfolio of the brand's tracked publications that is not in Portfolio Manager yet. */
export async function addAllLivePortfolios() {
  const scope = await access("performance.write");
  const options = await liveSourceOptions(scope.organizationId, scope.brandId);
  const taken = new Set((await listPortfolios(scope)).map((p) => p.name.toLowerCase()));
  let added = 0;
  for (const option of options) {
    if (option.wholeLinkedPortfolioId) continue;
    for (const p of option.portfolios) {
      if (p.linkedPortfolioId) continue;
      await createLive(scope, option.serviceId, p.name, `${option.publicationName} · ${p.name}`, taken);
      added += 1;
    }
  }
  go("/performance/portfolios", { notice: added ? `${added} Live portfolio${added === 1 ? "" : "s"} added.` : "Every Track Record portfolio is already here." });
}

/** Re-copy a Live portfolio from the publication's last Track Record sync now. */
export async function syncLiveNow(formData: FormData) {
  const scope = await access("performance.positions.edit");
  const portfolio = await getPortfolio(scope, text(formData, "portfolioId", 40));
  if (!portfolio || portfolio.kind !== "LIVE") go("/performance/portfolios", { error: "That Live portfolio no longer exists." });
  const result = await syncLivePortfolio(scope.organizationId, portfolio.id);
  await auditTrack(scope, "trackrecord.portfolio.synced", "track_portfolio", portfolio.id, { created: result.created, updated: result.updated, removed: result.removed });
  go(`/performance/${portfolio.id}`, result.ok ? { notice: result.message } : { error: result.message });
}

/** Stop following the source: the portfolio becomes Private and keeps every position as it is. */
export async function stopFollowingSource(formData: FormData) {
  const scope = await access("performance.write");
  const portfolio = await getPortfolio(scope, text(formData, "portfolioId", 40));
  if (!portfolio || portfolio.kind !== "LIVE") go("/performance/portfolios", { error: "That Live portfolio no longer exists." });
  await tenantDb(scope.organizationId).trackPortfolio.updateMany({ where: { id: portfolio.id }, data: { kind: "PRIVATE", serviceId: null, sourcePortfolio: null } });
  await auditTrack(scope, "trackrecord.portfolio.unlinked", "track_portfolio", portfolio.id);
  go(`/performance/${portfolio.id}?tab=settings`, { notice: "This is now a Private portfolio. Its positions were kept and no longer refresh from Track Record." });
}

/** Throw away the changes made in PubCommand to one Live position: the source's version comes back. */
export async function undoLiveChanges(formData: FormData) {
  const scope = await access("performance.positions.edit");
  const portfolio = await getPortfolio(scope, text(formData, "portfolioId", 40));
  if (!portfolio || portfolio.kind !== "LIVE") go("/performance/portfolios", { error: "That Live portfolio no longer exists." });
  const positionId = text(formData, "positionId", 40);
  const db = tenantDb(scope.organizationId);
  const position = UUID.test(positionId) ? await db.trackPosition.findFirst({ where: { id: positionId, portfolioId: portfolio.id, deletedAt: null, sourceKey: { not: null } } }) : null;
  if (!position) go(`/performance/${portfolio.id}`, { error: "That position no longer exists." });
  if (position.fillCount > 0) go(`/performance/${portfolio.id}/positions/${position.id}`, { error: "This position tracks fills. Remove its fills first." });
  await db.trackPosition.updateMany({ where: { id: position.id }, data: { editedAt: null } });
  await auditTrack(scope, "trackrecord.position.reverted", "track_position", position.id);
  const result = await syncLivePortfolio(scope.organizationId, portfolio.id);
  if (!result.ok) go(`/performance/${portfolio.id}/positions/${position.id}`, { error: result.message });
  const still = await db.trackPosition.findFirst({ where: { id: position.id, deletedAt: null }, select: { id: true } });
  if (!still) go(`/performance/${portfolio.id}`, { notice: `Your changes were undone. ${position.symbol} is no longer in the source, so it was removed.` });
  go(`/performance/${portfolio.id}/positions/${position.id}`, { notice: "Your changes were undone: entry, exit and status match Track Record again. Stop, target and notes you added are kept." });
}
