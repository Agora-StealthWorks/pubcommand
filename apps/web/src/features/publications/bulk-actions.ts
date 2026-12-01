"use server";

import { redirect } from "next/navigation";
import { requireIspyStaff } from "../ispy/console-auth";
import { text, uuidOrNull } from "../ispy/console-form";
import { bulkRemove, isBulkKind, undoBulkRemove, type BulkKind } from "./bulk";
import { isMergeKind, mergeNotice, mergeRecords, planMerge, type MergeKind, type MergePlan } from "./merge-records";
import { quickAddBrand, quickAddGuru, quickAddPublication, quickAddPublisher, type QuickAddResult, type RecordKind } from "./quick-add";

/**
 * Console → Publications directories: bulk remove (with undo) and quick add. Every action re-checks
 * platform.ispy.manage (the same permission as Manage); the work and its audits are in bulk.ts and quick-add.ts.
 */

const DIRECTORY: Record<BulkKind, string> = {
  publisher: "/publications/publishers",
  brand: "/publications/brands",
  publication: "/publications/publications",
  guru: "/publications/gurus",
};

const NOUN: Record<BulkKind, [string, string]> = {
  publisher: ["publisher", "publishers"],
  brand: ["brand", "brands"],
  publication: ["publication", "publications"],
  guru: ["guru", "gurus"],
};

const count = (n: number, kind: BulkKind) => `${n} ${NOUN[kind][n === 1 ? 0 : 1]}`;

/** Back to the directory the form came from (its filters kept), with a flash. */
function back(formData: FormData, kind: BulkKind, flash: Record<string, string>): never {
  const raw = String(formData.get("back") ?? "");
  const base = raw.startsWith(DIRECTORY[kind]) && !raw.startsWith("//") ? raw : DIRECTORY[kind];
  const [path, query = ""] = base.split("?");
  const params = new URLSearchParams(query);
  for (const k of ["error", "notice", "undo", "exists", "existsName", "existsRemoved"]) params.delete(k);
  for (const [k, v] of Object.entries(flash)) if (v) params.set(k, v);
  const s = params.toString();
  redirect(s ? `${path}?${s}` : path!);
}

function kindOf(formData: FormData): BulkKind {
  const kind = String(formData.get("kind") ?? "");
  return isBulkKind(kind) ? kind : "publication";
}

export async function bulkRemoveAction(formData: FormData) {
  const staff = await requireIspyStaff();
  const kind = kindOf(formData);
  const ids = formData.getAll("ids").map(uuidOrNull).filter((x): x is string => Boolean(x));
  if (!ids.length) back(formData, kind, { error: `Tick the ${NOUN[kind][1]} to remove first.` });
  const result = await bulkRemove(kind, ids, staff.userId);
  if (result.refused) back(formData, kind, { error: result.refused });
  if (!result.removed.length) back(formData, kind, { error: `Nothing removed. ${result.skipped.map((s) => `${s.name}: ${s.reason}.`).join(" ")}` });
  const parts = [
    `Removed ${count(result.removed.length, kind)}.`,
    result.promosUnlinked ? `${result.promosUnlinked} promo link${result.promosUnlinked === 1 ? "" : "s"} cleared; those promos are back in the review lists.` : null,
    result.skipped.length ? `Skipped ${result.skipped.map((s) => `${s.name} (${s.reason})`).join(", ")}.` : null,
  ];
  back(formData, kind, { notice: parts.filter(Boolean).join(" "), undo: result.batch });
}

export async function undoBulkRemoveAction(formData: FormData) {
  const staff = await requireIspyStaff();
  const kind = kindOf(formData);
  const result = await undoBulkRemove(text(formData, "batch", 64), staff.userId);
  if (!result.ok) back(formData, kind, { error: result.error });
  const skipped = result.skipped.length ? ` Not restored: ${result.skipped.map((s) => `${s.name} (${s.reason})`).join(", ")}.` : "";
  const flash = `Undone: ${count(result.restored, result.kind)} restored${result.linksRestored ? `, ${result.linksRestored} link${result.linksRestored === 1 ? "" : "s"} put back` : ""}.${skipped}`;
  back(formData, result.kind, result.restored ? { notice: flash } : { error: flash });
}

// ── Merge N… (the directories and iSpy → Lists) ───────────────────────────────────────────────────────────────────

const MERGE_HOME: Record<MergeKind, string> = { ...DIRECTORY, list: "/ispy/lists" };

const idsOf = (values: unknown[]) => values.map(uuidOrNull).filter((x): x is string => Boolean(x));

/** The merge popup's preview: read only, called again when the person picks another keeper. */
export async function previewMergeAction(kind: string, ids: string[], keeperId: string | null): Promise<MergePlan | { error: string }> {
  await requireIspyStaff();
  if (!isMergeKind(kind)) return { error: "Unknown record type." };
  return planMerge(kind, idsOf(ids), keeperId ? uuidOrNull(keeperId) : null);
}

/** Merge the ticked records into the one picked to keep (rules, audits and Brain notes in merge-records.ts). */
export async function mergeRecordsAction(formData: FormData) {
  const staff = await requireIspyStaff();
  const raw = String(formData.get("kind") ?? "");
  // An unknown kind merges nothing: back to the Publications directory with the reason.
  if (!isMergeKind(raw)) redirect(`/publications?${new URLSearchParams({ error: "Unknown record type: nothing merged." }).toString()}`);
  const kind: MergeKind = raw;
  const back = (flash: Record<string, string>): never => {
    const home = MERGE_HOME[kind];
    const given = String(formData.get("back") ?? "");
    const base = given.startsWith(home) && !given.startsWith("//") ? given : home;
    const [path, query = ""] = base.split("?");
    const params = new URLSearchParams(query);
    for (const k of ["error", "notice", "undo", "exists", "existsName", "existsRemoved"]) params.delete(k);
    for (const [k, v] of Object.entries(flash)) if (v) params.set(k, v);
    const s = params.toString();
    redirect(s ? `${path}?${s}` : path!);
  };
  const ids = idsOf(formData.getAll("ids"));
  const keeper = uuidOrNull(formData.get("keeper"));
  if (ids.length < 2 || !keeper) back({ error: "Tick at least two records and pick the one to keep." });
  const result = await mergeRecords(kind, ids, keeper!, staff.userId, { acknowledged: formData.get("ack") === "1" });
  if (result.error) back({ error: result.error });
  back(result.ok ? { notice: mergeNotice(result) } : { error: mergeNotice(result) });
}

function landed(formData: FormData, kind: RecordKind, result: QuickAddResult): never {
  if (result.ok) redirect(`${result.href}?${new URLSearchParams({ notice: result.notice }).toString()}`);
  if ("exists" in result) back(formData, kind, { exists: result.exists.href, existsName: result.exists.name, existsRemoved: result.exists.removed ? "1" : "" });
  back(formData, kind, { error: result.error });
}

export async function quickAddPublisherAction(formData: FormData) {
  const staff = await requireIspyStaff();
  const result = await quickAddPublisher({ name: text(formData, "name", 200), type: text(formData, "type"), feed: text(formData, "feed"), organizationId: uuidOrNull(formData.get("organizationId")) }, staff.userId);
  landed(formData, "publisher", result);
}

export async function quickAddBrandAction(formData: FormData) {
  const staff = await requireIspyStaff();
  const result = await quickAddBrand({ name: text(formData, "name", 200), publisherId: uuidOrNull(formData.get("publisherId")) }, staff.userId);
  landed(formData, "brand", result);
}

export async function quickAddPublicationAction(formData: FormData) {
  const staff = await requireIspyStaff();
  const result = await quickAddPublication(
    {
      name: text(formData, "name", 200),
      publisherId: uuidOrNull(formData.get("publisherId")),
      brandId: uuidOrNull(formData.get("brandId")),
      code: text(formData, "code", 40),
      funnel: text(formData, "funnel"),
      editorGuruId: uuidOrNull(formData.get("editorGuruId")),
    },
    staff.userId,
  );
  landed(formData, "publication", result);
}

export async function quickAddGuruAction(formData: FormData) {
  const staff = await requireIspyStaff();
  const editorOf = formData.getAll("editorOf").map(uuidOrNull).filter((x): x is string => Boolean(x));
  const result = await quickAddGuru({ name: text(formData, "name", 120), publisherId: uuidOrNull(formData.get("publisherId")), editorOf }, staff.userId);
  landed(formData, "guru", result);
}

