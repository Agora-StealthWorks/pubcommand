"use server";

/**
 * Console → Publications → Unlinked promo fields: link promo text to a registry record, create the record (it did
 * not exist yet), or dismiss the row. Needs platform.ispy.manage (the Publications pages' permission). Audited.
 * Creating a record is a person's decision here; promo text never creates one on its own.
 */
import { appendPlatformAudit } from "@pubcommand/db";
import { redirect } from "next/navigation";
import { requireIspyStaff } from "../ispy/console-auth";
import { ispyDb } from "../ispy/db";
import { clearRegistryCache, readRegistryIndex, RECHECK_JOB, recheckOpenReviews, reteachLinkedPromos, setOneLink } from "./registry-links";

const BACK = "/publications/unlinked";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id = (formData: FormData, key: string) => {
  const v = String(formData.get(key) ?? "").trim();
  return UUID.test(v) ? v : null;
};
const go = (flash: { error?: string; notice?: string }, filter = ""): never => {
  const p = new URLSearchParams(filter);
  if (flash.error) p.set("error", flash.error);
  if (flash.notice) p.set("notice", flash.notice);
  redirect(`${BACK}?${p.toString()}`);
};

async function loadReview(reviewId: string | null) {
  if (!reviewId) return null;
  return ispyDb((tx) => tx.registryLinkReview.findUnique({ where: { id: reviewId }, select: { id: true, entityType: true, promoId: true, rawText: true, status: true } }));
}

/** Link the promo to a registry record (a candidate, or one picked from the list). */
export async function linkReviewAction(formData: FormData) {
  const staff = await requireIspyStaff();
  const filter = String(formData.get("filter") ?? "");
  const review = await loadReview(id(formData, "reviewId"));
  const recordId = id(formData, "recordId");
  if (!review || !recordId) go({ error: "Pick a record to link." }, filter);
  const entityType = review!.entityType as "publisher" | "publication" | "guru";
  const ok = await ispyDb(async (tx) => {
    const linked = await setOneLink(tx, await readRegistryIndex(tx), review!.promoId, entityType, recordId!, staff.userId);
    if (linked) await tx.registryLinkReview.update({ where: { id: review!.id }, data: { status: "linked", reviewedById: staff.userId, reviewedAt: new Date() } });
    return linked;
  });
  if (!ok) go({ error: "That record no longer exists." }, filter);
  clearRegistryCache();
  // The promo's Brain notes name the new link (re-taught from its stored analysis after the response; no AI).
  reteachLinkedPromos([review!.promoId], staff.userId);
  await appendPlatformAudit({ actorId: staff.userId, action: "promo.registry_linked", targetType: "promo", targetId: review!.promoId, metadata: { entityType, recordId: recordId!, from: "review" } });
  go({ notice: `Linked “${review!.rawText}”.` }, filter);
}

/** Create the registry record from the text (admins), then link it. A publication or guru goes under the promo's publisher. */
export async function createFromReviewAction(formData: FormData) {
  const staff = await requireIspyStaff();
  const filter = String(formData.get("filter") ?? "");
  const review = await loadReview(id(formData, "reviewId"));
  if (!review) go({ error: "That row no longer exists." }, filter);
  const name = String(formData.get("name") ?? review!.rawText).trim().slice(0, 200);
  if (!name) go({ error: "Give it a name." }, filter);
  const entityType = review!.entityType as "publisher" | "publication" | "guru";
  const result = await ispyDb(async (tx) => {
    // draft-promos: write path by id: links the promo of a review row to the record just created
    const promo = await tx.promo.findUnique({ where: { id: review!.promoId }, select: { publisherRefId: true } });
    let recordId: string;
    if (entityType === "publisher") {
      recordId = (await tx.ispyPublisher.create({ data: { name, type: "COMPETITOR", isConfirmed: true }, select: { id: true } })).id;
    } else if (entityType === "publication") {
      if (!promo?.publisherRefId) return { error: "Link the promo's publisher first: a publication belongs to one publisher." };
      recordId = (await tx.ispyPublication.create({ data: { name, publisherId: promo.publisherRefId }, select: { id: true } })).id;
    } else {
      const taken = await tx.ispyGuru.findUnique({ where: { feed_name: { feed: "FINPUB", name } }, select: { id: true } });
      if (taken) return { error: `${name} is already a guru: link it instead.` };
      recordId = (await tx.ispyGuru.create({ data: { name, publisherId: promo?.publisherRefId ?? null }, select: { id: true } })).id;
    }
    await setOneLink(tx, await readRegistryIndex(tx), review!.promoId, entityType, recordId, staff.userId);
    await tx.registryLinkReview.update({ where: { id: review!.id }, data: { status: "linked", reviewedById: staff.userId, reviewedAt: new Date() } });
    return { recordId, entityType };
  });
  if ("error" in result) go({ error: result.error }, filter);
  const made = result as { recordId: string; entityType: string };
  clearRegistryCache();
  reteachLinkedPromos([review!.promoId], staff.userId);
  await appendPlatformAudit({ actorId: staff.userId, action: `ispy.${made.entityType}.created`, targetType: `ispy_${made.entityType}`, targetId: made.recordId, metadata: { from: "promo_review" } });
  await appendPlatformAudit({ actorId: staff.userId, action: "promo.registry_linked", targetType: "promo", targetId: review!.promoId, metadata: { entityType: made.entityType, recordId: made.recordId, from: "review_create" } });
  go({ notice: `Added ${name} to Publications and linked it.` }, filter);
}

/** Not a real publisher / publication / guru (or not worth linking): close the row. The job does not reopen it. */
export async function dismissReviewAction(formData: FormData) {
  const staff = await requireIspyStaff();
  const filter = String(formData.get("filter") ?? "");
  const review = await loadReview(id(formData, "reviewId"));
  if (!review) go({ error: "That row no longer exists." }, filter);
  await ispyDb((tx) => tx.registryLinkReview.update({ where: { id: review!.id }, data: { status: "dismissed", reviewedById: staff.userId, reviewedAt: new Date() } }));
  await appendPlatformAudit({ actorId: staff.userId, action: "registry_link_review.dismissed", targetType: "registry_link_review", targetId: review!.id, metadata: { entityType: review!.entityType } });
  go({ notice: `Dismissed “${review!.rawText}”.` }, filter);
}

/**
 * Re-check all: every open row is checked again against the registry as it is now (brand names, old names of merged
 * publishers, records added since); what now names one record links the promo where that link is empty and closes.
 * Links set by staff are never touched. Audited (each promo on its organization, the run on the platform).
 */
export async function recheckReviewsAction() {
  const staff = await requireIspyStaff();
  const r = await recheckOpenReviews({ actorId: staff.userId, via: "unlinked_page" });
  // A run that closed rows is already audited by recheckOpenReviews (promo_model.reviews_rechecked); one row per click.
  if (!r.resolved) await appendPlatformAudit({ actorId: staff.userId, action: "promo_model.reviews_recheck_run", targetType: "job", targetId: RECHECK_JOB, metadata: { reviews: r.reviews, resolved: r.resolved, promosLinked: r.promosLinked, conflicts: r.conflicts } });
  go({
    notice: r.resolved
      ? `Re-checked ${r.reviews} open row${r.reviews === 1 ? "" : "s"}: ${r.resolved} now match${r.resolved === 1 ? "es" : ""} a record and ${r.resolved === 1 ? "is" : "are"} linked.`
      : `Re-checked ${r.reviews} open row${r.reviews === 1 ? "" : "s"}: none match a record yet.`,
  });
}

/** Link now: start the promo-model.link-registry job (fills empty links on every promo; idempotent). */
export async function runLinkRegistryAction() {
  const staff = await requireIspyStaff();
  const { runJobNow } = await import("@/lib/jobs/runner");
  const result = await runJobNow("promo-model.link-registry", staff.userId);
  if (result.ok) await appendPlatformAudit({ actorId: staff.userId, action: "promo_model.registry_link_started", targetType: "job", targetId: "promo-model.link-registry" });
  go(result.ok ? { notice: "Linking promos to Publications: refresh in a minute." } : { error: "Could not start the link job." });
}
