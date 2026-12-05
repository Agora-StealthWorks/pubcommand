"use server";

import { redirect } from "next/navigation";
import { calendarAction, field, UUID, withMessage, type CalendarCtx } from "./context";
import { ignoreUnknownCode, keepAsTyped, linkEventHost, linkIssuePublication, linkIssueWriter } from "./needs-linking";
import type { CalendarScope } from "./records";
import { calendarSetupHref } from "./setup-sections";

const BACK = calendarSetupHref("links");

function scopeOf(ctx: CalendarCtx): CalendarScope {
  return { organizationId: ctx.resolved.id, brandId: ctx.brand.id, actorId: ctx.actorId };
}

function ids(formData: FormData, ...keys: string[]): string[] | null {
  const values = keys.map((key) => field(formData, key, 40).toLowerCase());
  return values.every((v) => UUID.test(v)) ? values : null;
}

/** Needs linking: a guest host name of an event → the picked guru. */
export async function linkEventHostAction(formData: FormData) {
  const ctx = await calendarAction("editorial.write", BACK);
  const picked = ids(formData, "eventId");
  const guru = field(formData, "guru", 300);
  if (!picked || !guru) redirect(withMessage(BACK, "error", "Pick a guru first."));
  const name = field(formData, "name", 120);
  const result = await linkEventHost(scopeOf(ctx), picked[0]!, name, guru);
  redirect(withMessage(BACK, result.ok ? "notice" : "error", result.ok ? `${name} is linked.` : result.error));
}

/** Needs linking: an issue's typed writer → the picked guru. */
export async function linkIssueWriterAction(formData: FormData) {
  const ctx = await calendarAction("editorial.write", BACK);
  const picked = ids(formData, "issueId");
  const guru = field(formData, "guru", 300);
  if (!picked || !guru) redirect(withMessage(BACK, "error", "Pick a guru first."));
  const result = await linkIssueWriter(scopeOf(ctx), picked[0]!, guru);
  redirect(withMessage(BACK, result.ok ? "notice" : "error", result.ok ? "Writer linked to the guru." : result.error));
}

/** Needs linking: an issue with an unknown publication code → one of the brand's publications. */
export async function linkIssuePublicationAction(formData: FormData) {
  const ctx = await calendarAction("editorial.write", BACK);
  const picked = ids(formData, "issueId");
  const publication = field(formData, "publication", 300);
  if (!picked || !publication) redirect(withMessage(BACK, "error", "Pick a publication first."));
  const result = await linkIssuePublication(scopeOf(ctx), picked[0]!, publication);
  redirect(withMessage(BACK, result.ok ? "notice" : "error", result.ok ? "Publication linked." : result.error));
}

/** Needs linking: keep the text as typed (the record leaves the list until its text changes). */
export async function keepAsTypedAction(formData: FormData) {
  const ctx = await calendarAction("editorial.write", BACK);
  const kind = field(formData, "kind", 10);
  const picked = ids(formData, "id");
  if (!picked || (kind !== "event" && kind !== "issue")) redirect(withMessage(BACK, "error", "Something went wrong. Reload the page and try again."));
  const result = await keepAsTyped(scopeOf(ctx), kind, picked[0]!);
  redirect(withMessage(BACK, result.ok ? "notice" : "error", result.ok ? "Kept as typed." : result.error));
}

/** Needs linking: ignore an issue's unknown publication code (only that row; it comes back if the code changes). */
export async function ignoreUnknownCodeAction(formData: FormData) {
  const ctx = await calendarAction("editorial.write", BACK);
  const picked = ids(formData, "issueId");
  if (!picked) redirect(withMessage(BACK, "error", "Something went wrong. Reload the page and try again."));
  const result = await ignoreUnknownCode(scopeOf(ctx), picked[0]!);
  redirect(withMessage(BACK, result.ok ? "notice" : "error", result.ok ? "Ignored. The issue page still shows the code." : result.error));
}
