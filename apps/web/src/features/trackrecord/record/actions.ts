"use server";

import { tenantDb } from "@pubcommand/db";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { trackAccess, type TrackScope } from "../context";
import { auditTrack } from "../server";
import { teachRecord } from "./brain";
import { parseServiceForm } from "./settings-parse";
import { connectionPubCodes, loadConnection } from "./connection";
import { brandServices } from "./data";
import { syncService, type ServiceRow } from "./sync";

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


/** Save one publication's Track Record settings, then re-read its source in the background. */
export async function saveServiceSettings(formData: FormData) {
  const publicationId = String(formData.get("publicationId") ?? "");
  const back = `/performance/settings/${publicationId}`;
  const scope = await writer(back);
  const entry = await publicationOf(scope, publicationId);
  if (!entry) go("/performance/settings", { error: "That publication is not in this brand." });

  const parsed = parseServiceForm(formData);
  if (!parsed.ok) go(back, { error: parsed.error });
  const { data } = parsed;
  const source = data.source;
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
