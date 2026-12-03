"use server";

import { assertAgentMay } from "@/lib/auth";
import { redirect } from "next/navigation";
import { calendarAction, field, UUID, withMessage, type CalendarCtx } from "./context";
import { findPromo, type LoadedPromo } from "./promos";
import { createPromoRecord, deletePromoRecord, movePromoStageRecord, updatePromoRecord, type CalendarScope } from "./records";

function scopeOf(ctx: CalendarCtx): CalendarScope {
  return { organizationId: ctx.resolved.id, brandId: ctx.brand.id, actorId: ctx.actorId };
}

export async function createPromoAction(formData: FormData) {
  const back = "/editorial/promos/new";
  const ctx = await calendarAction("editorial.write", back);
  const result = await createPromoRecord(scopeOf(ctx), formData);
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  redirect(withMessage(`/editorial/promos/${result.id}`, "notice", result.launchEvent ? "Promo saved. Its launch event is on the calendar." : "Promo saved."));
}

async function ownPromo(ctx: CalendarCtx, id: string): Promise<LoadedPromo> {
  const promo = UUID.test(id) ? await findPromo(ctx.resolved.id, ctx.brand.id, id) : null;
  if (!promo) redirect(withMessage("/editorial/promos", "error", "That promo no longer exists."));
  return promo;
}

export async function updatePromoAction(formData: FormData) {
  const ctx = await calendarAction("editorial.write", "/editorial/promos");
  const before = await ownPromo(ctx, field(formData, "promoId", 40));
  const result = await updatePromoRecord(scopeOf(ctx), before, formData);
  if (!result.ok) redirect(withMessage(`/editorial/promos/${before.id}/edit`, "error", result.error));
  redirect(withMessage(`/editorial/promos/${before.id}`, "notice", result.launchEvent ? "Saved. Its launch event is on the calendar." : "Saved."));
}

/** Move a promo to another stage (the board's quick control). */
export async function movePromoStageAction(formData: FormData) {
  const ctx = await calendarAction("editorial.write", "/editorial/promos");
  const before = await ownPromo(ctx, field(formData, "promoId", 40));
  const back = field(formData, "back", 20) === "detail" ? `/editorial/promos/${before.id}` : "/editorial/promos";
  const wanted = field(formData, "stage", 60);
  const result = await movePromoStageRecord(scopeOf(ctx), before, wanted);
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  redirect(withMessage(back, "notice", `${before.name}: ${wanted}.`));
}

export async function deletePromoAction(formData: FormData) {
  await assertAgentMay("delete", "editorial");
  const ctx = await calendarAction("editorial.write", "/editorial/promos");
  const promo = await ownPromo(ctx, field(formData, "promoId", 40));
  await deletePromoRecord(scopeOf(ctx), promo);
  redirect(withMessage("/editorial/promos", "notice", `${promo.name} deleted. Events and issues keep their dates; their promo link is hidden.`));
}
