"use server";

import { PLATFORM_PERMISSIONS, platformCan } from "@pubcommand/core";
import { appendPlatformAudit, platformTx } from "@pubcommand/db";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { readSession, readStaff, staffReady } from "@/lib/auth";
import { nyDate, SALES_FIELDS, type SalesMapping } from "@/features/reporting/fields";
import { GROUPS, parseView, salesBreakdown, type BreakdownRow, type Group } from "@/features/reporting/queries";
import { captureDaily, checkSourceHeaders, clearHistory, DAILY_SOURCE, HISTORY_SOURCE, startHistoryImport, stepHistoryImport } from "@/features/reporting/sync";
import { saveRegistryPublication } from "@/features/ispy/registry-save";
import { matchMailingsToIspy } from "@/features/mailings/ispy-match";
import { captureMailings, MAILINGS_SOURCE, relinkMailings } from "@/features/mailings/sync";
import { parseSpreadsheetId } from "../../../../modules/promo-studio/sheets";

/** Admin console → Reporting. Reading needs viewReporting; changing sources needs manageReporting. */

async function reportingStaff(permission: string): Promise<string | null> {
  const auth = await readSession();
  if (!auth.user || !auth.session) return null;
  const staff = await readStaff(auth.user.id);
  if (!staff || !staffReady(staff, auth.session) || !platformCan(staff.role, permission)) return null;
  return auth.user.id;
}

async function manager(): Promise<string> {
  const actorId = await reportingStaff(PLATFORM_PERMISSIONS.manageReporting);
  if (!actorId) back({ error: "Only super admins can change Reporting sources." });
  return actorId;
}

function back(flash: { error?: string; notice?: string }): never {
  const params = new URLSearchParams();
  if (flash.error) params.set("error", flash.error);
  if (flash.notice) params.set("notice", flash.notice);
  redirect(`/reporting/sources?${params.toString()}`);
}

const SOURCE_IDS = new Set([DAILY_SOURCE, HISTORY_SOURCE, "pub_sizes", MAILINGS_SOURCE]);

function sourceId(formData: FormData): string {
  const id = String(formData.get("id") ?? "");
  if (!SOURCE_IDS.has(id)) back({ error: "Unknown source." });
  return id;
}

/** An expanded row of the Sales report. `query` is the page's own URL query (filters and dates). */
export async function reportingBreakdown(query: string, group: Group, key: string): Promise<BreakdownRow[]> {
  if (!(await reportingStaff(PLATFORM_PERMISSIONS.viewReporting))) throw new Error("You do not have access to Reporting.");
  const params: Record<string, string[]> = {};
  for (const [name, value] of new URLSearchParams(query.slice(0, 20_000))) (params[name] ??= []).push(value);
  const view = parseView(params);
  return salesBreakdown(view.filters, GROUPS.some((g) => g.key === group) ? group : "creative", String(key).slice(0, 300));
}

export async function saveReportSource(formData: FormData) {
  const actorId = await manager();
  const id = sourceId(formData);
  // The history takes several sheets, one link per line; the daily sheet takes one.
  const lines = String(formData.get("sheet") ?? "").split(/[\n,\s]+/).map((l) => l.trim()).filter(Boolean);
  if (lines.length > 100) back({ error: "Up to 100 sheet links." });
  const sheets = lines.map((l) => parseSpreadsheetId(l));
  if (!sheets.length || sheets.some((s) => !s)) back({ error: "Paste Google Sheets links (docs.google.com/spreadsheets/d/…) or their ids, one per line." });
  if (id === DAILY_SOURCE && sheets.length > 1) back({ error: "The daily sheet takes one link." });
  const sheetIds = [...new Set(sheets as string[])];
  const spreadsheetId = sheetIds[0]!;
  const tab = String(formData.get("tab") ?? "").trim().slice(0, 100);
  if (/[\u0000-\u001f]/.test(tab)) back({ error: "That tab name has characters Google does not allow." });
  const enabled = formData.get("enabled") === "on";
  await platformTx((tx) => tx.reportSource.update({ where: { id }, data: { spreadsheetId, sheets: id === HISTORY_SOURCE ? sheetIds : [], tab, enabled, updatedById: actorId, lastHash: null } }));
  await appendPlatformAudit({ actorId, action: "reporting.source.updated", targetType: "report_source", targetId: id, metadata: { tab: tab || null, enabled, sheets: sheetIds.length } });
  back({ notice: sheetIds.length > 1 ? `Saved ${sheetIds.length} sheets.` : "Saved." });
}

export async function saveReportMapping(formData: FormData) {
  const actorId = await manager();
  const id = sourceId(formData);
  const source = await platformTx((tx) => tx.reportSource.findUniqueOrThrow({ where: { id } }));
  const mapping: SalesMapping = {};
  for (const field of SALES_FIELDS) {
    const header = String(formData.get(`map_${field.key}`) ?? "");
    // "" = "(not in sheet)" chosen on purpose, so the field is not matched by name again.
    mapping[field.key] = header && source.headers.includes(header) ? header : "";
  }
  await platformTx((tx) => tx.reportSource.update({ where: { id }, data: { mapping, updatedById: actorId, lastHash: null } }));
  await appendPlatformAudit({ actorId, action: "reporting.mapping.updated", targetType: "report_source", targetId: id, metadata: { fields: Object.keys(mapping).length } });
  back({ notice: "Column mapping saved. The next capture uses it." });
}

export async function checkReportHeaders(formData: FormData) {
  await manager();
  const id = sourceId(formData);
  let flash: { error?: string; notice?: string };
  try {
    const { headers } = await checkSourceHeaders(id);
    flash = { notice: headers.length ? `Read ${headers.length} columns. Check the mapping below.` : "The sheet has no header row right now." };
  } catch (error) {
    flash = { error: error instanceof Error ? error.message : "The sheet could not be read." };
  }
  back(flash);
}

export async function captureDailyNow() {
  const actorId = await manager();
  const result = await captureDaily({ trigger: "manual" });
  await appendPlatformAudit({ actorId, action: "reporting.capture.run", targetType: "report_source", targetId: DAILY_SOURCE, metadata: { status: result.status, rows: result.rows } });
  back(result.status === "FAILED" ? { error: result.message } : { notice: result.message });
}

/** Reporting → Sources → Mailings: read the sheet now, then link and match the last 10 days to iSpy. */
export async function captureMailingsNow() {
  const actorId = await manager();
  const result = await captureMailings({ trigger: "manual" });
  const relinked = result.status === "FAILED" ? null : await relinkMailings();
  const matched = result.status === "FAILED" ? null : await matchMailingsToIspy({ since: nyDate(new Date(), -10) });
  await appendPlatformAudit({ actorId, action: "reporting.mailings.run", targetType: "report_source", targetId: MAILINGS_SOURCE, metadata: { status: result.status, sends: result.sends, linked: relinked?.linked ?? 0, matched: matched?.auto ?? 0 } });
  if (result.status === "FAILED") back({ error: result.message });
  back({ notice: `${result.message} ${matched ? `iSpy: ${matched.auto} emails matched, ${matched.review} to review.` : ""}`.trim() });
}

/** Link sends again after a list synonym or pub code was added on Publications, and re-match every send to iSpy. */
export async function relinkMailingsAction() {
  const actorId = await manager();
  const relinked = await relinkMailings();
  const matched = await matchMailingsToIspy({ since: "2000-01-01" });
  await appendPlatformAudit({ actorId, action: "reporting.mailings.relinked", targetType: "report_source", targetId: MAILINGS_SOURCE, metadata: { checked: relinked.checked, linked: relinked.linked, matched: matched.auto, review: matched.review } });
  back({ notice: `Checked ${relinked.checked} unlinked sends: ${relinked.linked} now linked. iSpy: ${matched.auto} emails matched, ${matched.review} to review.` });
}

export async function startHistory() {
  const actorId = await manager();
  const source = await platformTx((tx) => tx.reportSource.findUnique({ where: { id: HISTORY_SOURCE } }));
  if (!source?.spreadsheetId) back({ error: "Paste the history sheet's link and click Save sheet first." });
  let started: { sheets: number; tabs: number };
  try {
    started = await startHistoryImport();
  } catch (error) {
    back({ error: error instanceof Error ? error.message : "The history sheet's tabs could not be listed." });
  }
  await appendPlatformAudit({ actorId, action: "reporting.history.started", targetType: "report_source", targetId: HISTORY_SOURCE });
  after(() => stepHistoryImport({ budgetMs: 4 * 60_000 }).then(() => undefined));
  back({ notice: `History import started: ${started.sheets} sheet${started.sheets === 1 ? "" : "s"}, ${started.tabs} tab${started.tabs === 1 ? "" : "s"}, read in blocks of 25,000 rows. This page shows each tab's progress.` });
}

/** Delete everything the history import saved (daily-sheet days stay). Needs the confirm box ticked. */
export async function clearHistoryAction(formData: FormData) {
  const actorId = await manager();
  if (formData.get("confirm") !== "on") back({ error: "Tick the box to confirm, then click Clear history." });
  const cleared = await clearHistory();
  await appendPlatformAudit({ actorId, action: "reporting.history.cleared", targetType: "report_source", targetId: HISTORY_SOURCE, metadata: cleared });
  back({ notice: `History cleared: ${cleared.rows.toLocaleString("en-US")} sales rows removed. Days saved from the daily sheet were kept.` });
}

export async function stopHistory() {
  const actorId = await manager();
  await platformTx((tx) => tx.reportSource.update({ where: { id: HISTORY_SOURCE }, data: { status: "IDLE", lastError: "Stopped by staff." } }));
  await appendPlatformAudit({ actorId, action: "reporting.history.stopped", targetType: "report_source", targetId: HISTORY_SOURCE });
  back({ notice: "History import stopped. Start it again to re-import from the top." });
}

/**
 * Reporting → Publication size → Not in the registry: add a pub code from the list size sheet to the Publications
 * registry (the one publication record), through the same save as Console → Publications.
 */
export async function addSizePublicationAction(formData: FormData) {
  const actorId = await reportingStaff(PLATFORM_PERMISSIONS.manageReporting);
  const to = (flash: { error?: string; notice?: string }): never => redirect(`/reporting/publications/missing?${new URLSearchParams(flash as Record<string, string>)}`);
  if (!actorId) to({ error: "Only super admins can add publications here." });
  const code = String(formData.get("code") ?? "").trim().slice(0, 20);
  const name = String(formData.get("name") ?? "").trim().slice(0, 200);
  const publisherId = String(formData.get("publisher") ?? "");
  const brandId = String(formData.get("brand") ?? "") || null;
  const funnelText = String(formData.get("funnel") ?? "");
  const funnel = funnelText || null;
  if (!code || !name || !/^[0-9a-f-]{36}$/i.test(publisherId)) to({ error: "Give it a name and choose its publisher." });
  if (brandId && !/^[0-9a-f-]{36}$/i.test(brandId)) to({ error: "Choose a brand from the list." });
  const result = await saveRegistryPublication({ id: null, name, recordId: null, publisherId, brandId, aliases: [], code, funnel, via: "reporting_pub_sizes" }, actorId!);
  if (!result.ok) to({ error: result.error });
  to({ notice: `${name} (${code.toUpperCase()}) added to the Publications registry.` });
}
