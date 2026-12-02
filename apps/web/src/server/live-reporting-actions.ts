"use server";

import { PLATFORM_PERMISSIONS } from "@pubcommand/core";
import { appendPlatformAudit, platformTx, Prisma } from "@pubcommand/db";
import { redirect } from "next/navigation";
import { clearLiveCache } from "@/features/live-reporting/cache";
import { KEEN_FIELD_DEFAULTS } from "@/features/live-reporting/keen";
import { fetchBoard, groupTotal, loadSource, sealSecret, sourceName, type LiveSourceRow } from "@/features/live-reporting/sources";
import { kindHasBoard, SOURCE_KINDS } from "@/features/live-reporting/types";
import { consoleLiveViewer } from "@/features/live-reporting/viewer";

/** Console → Reporting → Sources → Joe's Live Boards: each group's feed, keys and lock. manageReporting only. */

function back(flash: { error?: string; notice?: string }): never {
  const params = new URLSearchParams();
  if (flash.error) params.set("error", flash.error);
  if (flash.notice) params.set("notice", flash.notice);
  redirect(`/reporting/sources?${params.toString()}#live-boards`);
}

async function manager(): Promise<string> {
  const v = await consoleLiveViewer(PLATFORM_PERMISSIONS.manageReporting);
  if (!v.ok || !v.actorId) back({ error: "Only super admins can change Reporting sources." });
  return v.actorId;
}

const text = (formData: FormData, name: string, max = 500) => String(formData.get(name) ?? "").trim().slice(0, max);

async function sourceFrom(formData: FormData): Promise<LiveSourceRow> {
  const id = text(formData, "id", 60);
  const row = id ? await loadSource(id) : null;
  if (!row) back({ error: "Unknown live board." });
  return row;
}

/** Saves a group's feed. "Save and test" (then=test) reads the feed right after saving. */
export async function saveLiveSource(formData: FormData) {
  const actorId = await manager();
  const row = await sourceFrom(formData);
  const name = sourceName(row);
  const kind = text(formData, "kind", 40);
  if (!SOURCE_KINDS.some((k) => k.value === kind)) back({ error: "Choose how this group's orders are read." });
  const endpoint = text(formData, "endpoint", 500);
  if ((kind === "sandlot_board" || kind === "sandlot_group") && !/^https:\/\/[^\s]+$/i.test(endpoint)) back({ error: `${name}: the feed address must be an https:// link.` });
  if (kind === "keen" && !/^[A-Za-z0-9]{8,64}$/.test(endpoint)) back({ error: `${name}: enter the Keen project ID (letters and numbers).` });
  const linked = text(formData, "linkedOrganizationId", 60) || null;
  if (linked) {
    const org = await platformTx((tx) => tx.organization.findFirst({ where: { id: linked, deletedAt: null }, select: { id: true } }));
    if (!org) back({ error: "That organization no longer exists." });
  }
  const publisherId = text(formData, "publisherId", 60) || null;
  if (publisherId) {
    const publisher = await platformTx((tx) => tx.ispyPublisher.findUnique({ where: { id: publisherId }, select: { id: true } }));
    if (!publisher) back({ error: "That publisher is no longer in Publications." });
  }
  const locked = formData.get("locked") === "on";
  if (locked && !linked) back({ error: `${name}: choose its organization before locking the board (members of that organization can still open it).` });

  const settings: Record<string, string> = {};
  const groupKey = text(formData, "groupKey", 60);
  if (groupKey) settings.groupKey = groupKey;
  const authHeader = text(formData, "authHeader", 60);
  if (authHeader) {
    if (!/^[A-Za-z0-9-]{1,60}$/.test(authHeader)) back({ error: "The key header name can only use letters, numbers and dashes." });
    settings.authHeader = authHeader;
  }
  for (const key of Object.keys(KEEN_FIELD_DEFAULTS) as (keyof typeof KEEN_FIELD_DEFAULTS)[]) {
    const value = text(formData, `keen_${key}`, 200);
    if (value && value !== KEEN_FIELD_DEFAULTS[key]) settings[key] = value;
  }

  const secret = String(formData.get("secret") ?? "").trim();
  const clearSecret = formData.get("clearSecret") === "on";
  const secretData = secret ? sealSecret(secret.slice(0, 4000)) : clearSecret ? { secretEnc: null, secretHint: null } : {};

  await platformTx((tx) =>
    tx.liveReportSource.update({
      where: { id: row.id },
      data: {
        kind,
        endpoint,
        feedLabel: text(formData, "feedLabel", 60) || row.feedLabel,
        publisherId,
        linkedOrganizationId: linked,
        locked,
        enabled: formData.get("enabled") === "on",
        settings: Object.keys(settings).length ? (settings as Prisma.InputJsonValue) : Prisma.DbNull,
        ...secretData,
        ...(kind !== row.kind || endpoint !== row.endpoint || secret || clearSecret ? { status: "IDLE", lastError: null } : {}),
        updatedById: actorId,
      },
    }),
  );
  clearLiveCache();
  // Never the key itself: only whether one was set or removed.
  await appendPlatformAudit({
    actorId,
    action: "reporting.live_source.updated",
    targetType: "live_report_source",
    targetId: row.id,
    metadata: { kind, locked, linkedOrganizationId: linked, publisherId, keyChanged: Boolean(secret), keyRemoved: clearSecret && !secret },
  });
  if (formData.get("then") === "test") {
    const saved = await loadSource(row.id);
    if (saved) back(await runTest(actorId, saved, `${name} saved. `));
  }
  back({ notice: `${name} saved.` });
}

/** Reads this group's feed once now and reports what came back (numbers only). Records OK/FAILED and audits the test. */
async function runTest(actorId: string, row: LiveSourceRow, prefix = ""): Promise<{ error?: string; notice?: string }> {
  if (row.kind === "none") return { notice: `${prefix}${sourceName(row)} is not connected yet, so there is nothing to test.` };
  clearLiveCache();
  let result: { error?: string; notice?: string };
  try {
    if (kindHasBoard(row.kind)) {
      const board = await fetchBoard(row);
      result = { notice: `${prefix}Test worked: ${board.orders.toLocaleString("en-US")} orders and $${Math.round(board.revenue).toLocaleString("en-US")} today, ${board.promos.length} promo codes.` };
    } else {
      const g = await groupTotal(row, { allBoards: true });
      result = g.ok ? { notice: `${prefix}Test worked: $${Math.round(g.revenue).toLocaleString("en-US")} and ${g.orders.toLocaleString("en-US")} orders today.` } : { error: `${prefix}Test failed: ${g.note || "no numbers."}` };
    }
  } catch (error) {
    result = { error: `${prefix}Test failed: ${error instanceof Error ? error.message : "could not read the feed."}` };
  }
  await platformTx((tx) =>
    tx.liveReportSource.update({ where: { id: row.id }, data: result.error ? { status: "FAILED", lastError: result.error.slice(0, 500) } : { status: "OK", lastError: null, lastOkAt: new Date() } }),
  );
  await appendPlatformAudit({ actorId, action: "reporting.live_source.tested", targetType: "live_report_source", targetId: row.id, metadata: { ok: !result.error } });
  return result;
}
