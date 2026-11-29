"use server";

import { tenantDb, type Prisma } from "@pubcommand/db";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { parseSheetUrl } from "../../../../../../modules/performance/sources";
import { SHEET_FIELDS } from "../../../../../../modules/performance/record-sheet";
import { trackAccess, type TrackScope } from "../context";
import { auditTrack } from "../server";
import { teachRecord } from "./brain";
import { connectionPubCodes, loadConnection, sheetTabNames } from "./connection";
import { brandServices } from "./data";
import { serviceTabs, syncService, type ServiceRow } from "./sync";

function go(path: string, message?: { error?: string; notice?: string }): never {
  const query = message?.error ? `?error=${encodeURIComponent(message.error)}` : message?.notice ? `?notice=${encodeURIComponent(message.notice)}` : "";
  redirect(`${path}${query}`);
}

async function writer(back: string): Promise<TrackScope> {
  const access = await trackAccess("performance.write");
  if (!access.ok) go(back, { error: access.error });
  return access.scope;
}

function safeBack(value: FormDataEntryValue | null, fallback: string): string {
  const text = String(value ?? "");
  return text.startsWith("/performance") && !text.startsWith("//") ? text : fallback;
}

async function publicationOf(scope: TrackScope, publicationId: string) {
  return (await brandServices(scope.organizationId, scope.brandId, { includeInactive: true })).find((e) => e.publication.id === publicationId) ?? null;
}

function runSyncLater(scope: TrackScope, service: ServiceRow) {
  after(async () => {
    try {
      const result = await syncService(scope.organizationId, service);
      const publication = (await publicationOf(scope, service.publicationId))?.publication;
      if (result.ok && publication) await teachRecord(scope.organizationId, service, publication, scope.actorId);
    } catch (error) {
      console.error("track record sync failed", error);
    }
  });
}

const SOURCES = new Set(["AIRTABLE", "GSHEET", "NONE"]);
const KINDS = new Set(["TRADING", "HYBRID", "INVESTING"]);
const BENCHMARKS = new Set(["SPY", "QQQ", "IWM", "DIA", "MDY"]);

/** Save one publication's Track Record settings, then re-read its source in the background. */
export async function saveServiceSettings(formData: FormData) {
  const publicationId = String(formData.get("publicationId") ?? "");
  const back = `/performance/settings/${publicationId}`;
  const scope = await writer(back);
  const entry = await publicationOf(scope, publicationId);
  if (!entry) go("/performance/settings", { error: "That publication is not in this brand." });

  const source = String(formData.get("source") ?? "NONE");
  if (!SOURCES.has(source)) go(back, { error: "Pick where the trades come from." });
  const airtablePubCode = String(formData.get("airtablePubCode") ?? "").trim().toUpperCase() || null;
  if (source === "AIRTABLE" && !airtablePubCode) go(back, { error: "Pick the publication's Pub Code in the Airtable." });

  const sheetText = String(formData.get("sheet") ?? "").trim();
  const parsed = sheetText ? parseSheetUrl(sheetText) : null;
  if (source === "GSHEET" && !parsed) go(back, { error: "Paste the Google Sheet's link (or its id)." });

  const tabs: { tab: string; portfolio: string; inHeadline: boolean }[] = [];
  for (let i = 0; i < 40; i++) {
    const tab = String(formData.get(`tab_${i}`) ?? "").trim();
    if (!tab) continue;
    if (tabs.some((t) => t.tab === tab)) continue;
    tabs.push({ tab: tab.slice(0, 120), portfolio: String(formData.get(`tabPortfolio_${i}`) ?? "").trim().slice(0, 120) || tab.slice(0, 120), inHeadline: formData.get(`tabHeadline_${i}`) === "on" });
  }
  if (source === "GSHEET" && !tabs.length) go(back, { error: "Add at least one tab to read." });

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
  const db = tenantDb(scope.organizationId);
  let service: ServiceRow;
  if (entry.service) {
    await db.trackRecordService.updateMany({ where: { id: entry.service.id }, data });
    service = (await db.trackRecordService.findFirst({ where: { id: entry.service.id } }))!;
    await auditTrack(scope, "track_record.service_update", "track_record_service", service.id, { publication: entry.publication.code, source });
  } else {
    service = await db.trackRecordService.create({ data: { ...data, organizationId: scope.organizationId, brandId: scope.brandId, publicationId, createdById: scope.actorId } });
    await auditTrack(scope, "track_record.service_create", "track_record_service", service.id, { publication: entry.publication.code, source });
  }
  if (source !== "NONE") {
    runSyncLater(scope, service);
    go(back, { notice: "Saved. Reading the source now; refresh in a minute to see the trades." });
  }
  go(back, { notice: "Saved. This publication is not tracked." });
}

/** Re-read one publication's source now. */
export async function syncServiceNow(formData: FormData) {
  const publicationId = String(formData.get("publicationId") ?? "");
  const back = safeBack(formData.get("back"), "/performance/sync");
  const scope = await writer(back);
  const entry = await publicationOf(scope, publicationId);
  if (!entry?.service || entry.service.source === "NONE") go(back, { error: "That publication has no source to sync." });
  const result = await syncService(scope.organizationId, entry.service);
  if (result.ok) await teachRecord(scope.organizationId, entry.service, entry.publication, scope.actorId);
  await auditTrack(scope, "track_record.sync", "track_record_service", entry.service.id, { ok: result.ok, trades: result.trades, issues: result.issues });
  go(back, result.ok ? { notice: `${entry.publication.name}: ${result.message}` } : { error: `${entry.publication.name}: ${result.message}` });
}

/** Re-read every tracked publication of the brand now. */
export async function syncAllNow() {
  const scope = await writer("/performance/sync");
  const entries = (await brandServices(scope.organizationId, scope.brandId)).filter((e) => e.service && e.service.source !== "NONE");
  let ok = 0;
  for (const entry of entries) {
    const result = await syncService(scope.organizationId, entry.service!);
    if (result.ok) ok++;
  }
  await auditTrack(scope, "track_record.sync_all", "brand", scope.brandId, { publications: entries.length, ok });
  go("/performance/sync", { notice: `Synced ${ok} of ${entries.length} publications.` });
}

/** Fill the tab list from the sheet (needs the shared Google service account). Keeps tabs already set. */
export async function loadSheetTabs(formData: FormData) {
  const publicationId = String(formData.get("publicationId") ?? "");
  const back = `/performance/settings/${publicationId}`;
  const scope = await writer(back);
  const entry = await publicationOf(scope, publicationId);
  if (!entry?.service?.sheetId) go(back, { error: "Save the sheet link first." });
  let names: string[];
  try {
    names = await sheetTabNames(entry.service.sheetId);
  } catch (error) {
    go(back, { error: error instanceof Error ? error.message : "The tabs could not be listed." });
  }
  const existing = serviceTabs(entry.service);
  const merged = [...existing, ...names.filter((n) => !existing.some((t) => t.tab === n)).map((tab) => ({ tab, portfolio: tab, inHeadline: true }))];
  await tenantDb(scope.organizationId).trackRecordService.updateMany({ where: { id: entry.service.id }, data: { sheetTabs: merged } });
  await auditTrack(scope, "track_record.tabs_loaded", "track_record_service", entry.service.id, { tabs: names.length });
  go(back, { notice: `${names.length} tabs found. Untick the ones that are not trade lists, or delete their names, then save.` });
}

/** Give every publication without a source the shared Airtable when Airtable has its pub code. */
export async function matchByPubCode() {
  const scope = await writer("/performance/settings");
  const codes = new Set(connectionPubCodes(await loadConnection()).map((c) => c.code));
  const entries = (await brandServices(scope.organizationId, scope.brandId)).filter((e) => (!e.service || (e.service.source === "NONE" && !e.service.lastSyncAt)) && codes.has(e.publication.code.toUpperCase()));
  const db = tenantDb(scope.organizationId);
  for (const entry of entries) {
    const data = { source: "AIRTABLE", airtablePubCode: entry.publication.code.toUpperCase() };
    let service: ServiceRow;
    if (entry.service) {
      await db.trackRecordService.updateMany({ where: { id: entry.service.id }, data });
      service = { ...entry.service, ...data };
    } else {
      service = await db.trackRecordService.create({ data: { ...data, organizationId: scope.organizationId, brandId: scope.brandId, publicationId: entry.publication.id, createdById: scope.actorId } });
    }
    await auditTrack(scope, "track_record.service_matched", "track_record_service", service.id, { publication: entry.publication.code });
    runSyncLater(scope, service);
  }
  go("/performance/settings", { notice: entries.length ? `${entries.length} publications linked to the Airtable by pub code. Reading them now.` : "No unassigned publication has a matching pub code in the Airtable." });
}
