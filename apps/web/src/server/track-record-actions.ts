"use server";

import { PLATFORM_PERMISSIONS, platformCan } from "@pubcommand/core";
import { appendPlatformAudit, rawPrisma, tenantDb } from "@pubcommand/db";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { readSession, readStaff, staffReady } from "@/lib/auth";
import { teachRecord } from "@/features/trackrecord/record/brain";
import { authSecret, connectionPubCodes, loadConnection, parseServiceAccount, parseAirtableBase, refreshPubCodes } from "@/features/trackrecord/record/connection";
import { syncService, type ServiceRow } from "@/features/trackrecord/record/sync";
import { encryptSecret } from "../../../../modules/performance/sources";

/** Admin console → Track Record: the shared Airtable and Google service account, and syncing every publication. */

async function trackStaff() {
  const auth = await readSession();
  if (!auth.user || !auth.session?.mfaVerified) redirect("/2fa");
  const staff = await readStaff(auth.user.id);
  if (!staff || !staffReady(staff, auth.session) || !platformCan(staff.role, PLATFORM_PERMISSIONS.manageModules)) {
    redirect("/track-record?error=Only staff who manage apps can change the Track Record connection.");
  }
  return auth.user.id;
}

function back(flash: { error?: string; notice?: string }): never {
  const params = new URLSearchParams();
  if (flash.error) params.set("error", flash.error);
  if (flash.notice) params.set("notice", flash.notice);
  redirect(`/track-record?${params.toString()}`);
}

const TABLE_ID = /^[A-Za-z0-9 _()&-]{1,80}$/;

export async function saveTrackRecordConnection(formData: FormData) {
  const actorId = await trackStaff();
  const baseText = String(formData.get("base") ?? "").trim();
  const base = baseText ? parseAirtableBase(baseText) : null;
  if (baseText && !base) back({ error: "Paste the Airtable base link (airtable.com/app…) or its id." });
  const tables: Record<string, string | null> = {};
  for (const key of ["portfoliosTable", "positionsTable", "tradesTable"] as const) {
    const value = String(formData.get(key) ?? "").trim();
    if (value && !TABLE_ID.test(value)) back({ error: "Table names or ids may use letters, digits, spaces and - _ ( ) & only." });
    tables[key] = value || null;
  }
  const token = String(formData.get("token") ?? "").trim();
  const googleKey = String(formData.get("googleKey") ?? "").trim();
  const account = googleKey ? parseServiceAccount(googleKey) : null;
  if (googleKey && !account) back({ error: "That is not a Google service account JSON key (it needs client_email and private_key)." });
  const secret = authSecret();
  const data = {
    airtableBase: base,
    ...tables,
    ...(token ? { airtableTokenEnc: encryptSecret(token, secret) } : {}),
    ...(account ? { googleKeyEnc: encryptSecret(googleKey, secret), googleClientEmail: account.client_email } : {}),
    ...(formData.get("removeGoogle") === "on" ? { googleKeyEnc: null, googleClientEmail: null } : {}),
    updatedById: actorId,
  };
  await rawPrisma().trackRecordConnection.upsert({ where: { id: "default" }, create: { id: "default", ...data }, update: data });
  await appendPlatformAudit({ actorId, action: "track_record.connection_update", targetType: "track_record_connection", targetId: "default", metadata: { base: Boolean(base), token: Boolean(token), google: Boolean(account) } });
  const check = base ? await refreshPubCodes() : null;
  back(check && !check.ok ? { error: `Saved, but the Airtable could not be read: ${check.message}` } : { notice: `Saved.${check ? ` ${check.message}` : ""}` });
}

export async function refreshTrackRecordCodes() {
  const actorId = await trackStaff();
  const result = await refreshPubCodes();
  await appendPlatformAudit({ actorId, action: "track_record.codes_refresh", targetType: "track_record_connection", targetId: "default", metadata: { ok: result.ok, codes: result.codes.length } });
  back(result.ok ? { notice: result.message } : { error: result.message });
}

/** Re-read every tracked publication in every organization now (the hourly job does the same). */
export async function syncAllTrackRecords() {
  const actorId = await trackStaff();
  const services = await rawPrisma().trackRecordService.findMany({ where: { source: { in: ["AIRTABLE", "GSHEET"] } } });
  const publications = await rawPrisma().calendarPublication.findMany({ where: { id: { in: services.map((s) => s.publicationId) } }, select: { id: true, code: true, name: true } });
  const byId = new Map(publications.map((p) => [p.id, p]));
  let ok = 0;
  for (const service of services) {
    const fresh = await tenantDb(service.organizationId).trackRecordService.findFirst({ where: { id: service.id } });
    if (!fresh) continue;
    const result = await syncService(service.organizationId, fresh);
    if (result.ok) {
      ok++;
      const publication = byId.get(service.publicationId);
      if (publication) await teachRecord(service.organizationId, fresh, publication, null);
    }
  }
  await appendPlatformAudit({ actorId, action: "track_record.sync_all", targetType: "track_record_connection", targetId: "default", metadata: { publications: services.length, ok } });
  back({ notice: `Synced ${ok} of ${services.length} publications.` });
}

/**
 * Give every active publication that has no Track Record settings yet the shared Airtable, when the Airtable has
 * its pub code. Publications already set (Airtable, sheet or not tracked) are never changed. Reads them in the
 * background after the response.
 */
export async function matchAllByPubCode() {
  const actorId = await trackStaff();
  const codes = new Set(connectionPubCodes(await loadConnection()).map((c) => c.code));
  if (!codes.size) back({ error: "Connect the Airtable and read it first." });
  const [publications, services] = await Promise.all([
    rawPrisma().calendarPublication.findMany({ where: { active: true }, select: { id: true, code: true, name: true, organizationId: true, brandId: true } }),
    rawPrisma().trackRecordService.findMany({ select: { publicationId: true } }),
  ]);
  const taken = new Set(services.map((s) => s.publicationId));
  const matches = publications.filter((p) => !taken.has(p.id) && codes.has(p.code.toUpperCase()));
  const created: { organizationId: string; service: ServiceRow; publication: (typeof matches)[number] }[] = [];
  for (const p of matches) {
    const service = await tenantDb(p.organizationId).trackRecordService.create({
      data: { organizationId: p.organizationId, brandId: p.brandId, publicationId: p.id, source: "AIRTABLE", airtablePubCode: p.code.toUpperCase(), createdById: actorId },
    });
    created.push({ organizationId: p.organizationId, service, publication: p });
  }
  await appendPlatformAudit({ actorId, action: "track_record.match_all", targetType: "track_record_connection", targetId: "default", metadata: { linked: created.length } });
  after(async () => {
    for (const item of created) {
      try {
        const result = await syncService(item.organizationId, item.service);
        if (result.ok) await teachRecord(item.organizationId, item.service, item.publication, actorId);
      } catch (error) {
        console.error("track record sync failed", error);
      }
    }
  });
  back({ notice: created.length ? `${created.length} publications linked to the Airtable by pub code. Reading them now; refresh in a few minutes.` : "No unassigned publication has a matching pub code in the Airtable." });
}
