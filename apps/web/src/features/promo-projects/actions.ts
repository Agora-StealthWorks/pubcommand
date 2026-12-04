"use server";

import { redirect } from "next/navigation";
import { assertAgentMay } from "@/lib/auth";
import { calendarAction, field, optional, url, UUID, withMessage, type CalendarCtx } from "../calendar/context";
import { isDay } from "../../../../../modules/editorial/dates";
import { loadProject, type LoadedProject } from "./data";
import { canSeeDrafts, holdsViewAll } from "./draft-access";
import { addProjectPerson, createProject, moveProjectStage, removeProject, removeProjectPerson, updateProject, type ProjectInput, type ProjectScope } from "./records";

const BOARD = "/editorial/promos";

function scopeOf(ctx: CalendarCtx): ProjectScope {
  return { organizationId: ctx.resolved.id, brandId: ctx.brand.id, actorId: ctx.actorId, userId: ctx.effectiveUserId };
}

function day(formData: FormData, key: string): string | null {
  const value = field(formData, key, 10);
  return isDay(value) ? value : null;
}

function ids(formData: FormData, key: string): string[] {
  return [...new Set(formData.getAll(key).map((v) => String(v).trim()).filter((v) => UUID.test(v)))].slice(0, 20);
}

function inputFrom(formData: FormData): ProjectInput {
  const publicationId = field(formData, "publicationId", 40);
  return {
    title: field(formData, "title", 200),
    publicationId: UUID.test(publicationId) ? publicationId : null,
    guruIds: ids(formData, "guruIds"),
    format: optional(formData, "format", 80),
    targetedDate: day(formData, "targetedDate"),
    launchDate: day(formData, "launchDate"),
    launchEstimated: formData.get("launchEstimated") === "1",
    notes: optional(formData, "notes", 10_000),
    hotlistPageUrl: url(formData, "hotlistPageUrl"),
    promoFileUrl: url(formData, "promoFileUrl"),
  };
}

/** The project, in the current brand (pages of another brand's project open through /editorial/open). */
async function ownProject(ctx: CalendarCtx, id: string): Promise<LoadedProject> {
  const loaded = UUID.test(id) ? await loadProject(ctx.resolved.id, id) : null;
  if (!loaded || loaded.project.brandId !== ctx.brand.id) redirect(withMessage(BOARD, "error", "That promo project no longer exists in this brand."));
  return loaded;
}

/** "+ Promo project": a project without a copy platform (its promo starts as a draft), in the chosen stage. */
export async function createProjectAction(formData: FormData) {
  const back = `${BOARD}/new`;
  const ctx = await calendarAction("editorial.write", back);
  const result = await createProject(scopeOf(ctx), { ...inputFrom(formData), stageId: field(formData, "stageId", 40), copywriterIds: ids(formData, "copywriterIds") });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  redirect(withMessage(`${BOARD}/${result.id}`, "notice", result.launchEvent ? "Promo project added. Its launch event is on the calendar." : "Promo project added."));
}

export async function updateProjectAction(formData: FormData) {
  const ctx = await calendarAction("editorial.write", BOARD);
  const loaded = await ownProject(ctx, field(formData, "projectId", 40));
  const result = await updateProject(scopeOf(ctx), loaded, inputFrom(formData));
  if (!result.ok) redirect(withMessage(`${BOARD}/${loaded.project.id}/edit`, "error", result.error));
  const notice = !result.changed.length ? "Nothing changed." : result.launchEvent ? "Saved. Its launch event is on the calendar." : "Saved.";
  redirect(withMessage(`${BOARD}/${loaded.project.id}`, "notice", notice));
}

/** "Move to" on the project page and the board. */
export async function moveProjectStageAction(formData: FormData) {
  const ctx = await calendarAction("editorial.write", BOARD);
  const loaded = await ownProject(ctx, field(formData, "projectId", 40));
  const back = field(formData, "back", 20) === "board" ? BOARD : `${BOARD}/${loaded.project.id}`;
  const draftsVisible = canSeeDrafts({ userId: ctx.effectiveUserId, viewAll: holdsViewAll(ctx.subject, ctx.scope), project: loaded.project });
  const result = await moveProjectStage(scopeOf(ctx), loaded, field(formData, "stageId", 40), { draftsVisible, who: ctx.auth.user.name || ctx.auth.user.email });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  const notice = !result.changed
    ? "It is already in that stage."
    : result.wentLive
      ? `${loaded.promo.title}: ${result.stage.name}. ${result.wentLive} is live now.`
      : result.stillLive
        ? `${loaded.promo.title}: ${result.stage.name}. The promo stays live.`
        : result.analyzing
          ? `${loaded.promo.title}: ${result.stage.name}. Analyzing the newest draft.`
          : `${loaded.promo.title}: ${result.stage.name}.`;
  redirect(withMessage(back, "notice", notice));
}

export async function addProjectPersonAction(formData: FormData) {
  const ctx = await calendarAction("editorial.write", BOARD);
  const loaded = await ownProject(ctx, field(formData, "projectId", 40));
  const back = `${BOARD}/${loaded.project.id}`;
  const role = field(formData, "role", 20);
  const result = await addProjectPerson(scopeOf(ctx), loaded, field(formData, "userId", 40), role === "editor" || role === "viewer" ? role : "copywriter");
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  redirect(withMessage(back, "notice", `${result.name} added.`));
}

export async function removeProjectPersonAction(formData: FormData) {
  await assertAgentMay("delete", "editorial");
  const ctx = await calendarAction("editorial.write", BOARD);
  const loaded = await ownProject(ctx, field(formData, "projectId", 40));
  const back = `${BOARD}/${loaded.project.id}`;
  const result = await removeProjectPerson(scopeOf(ctx), loaded, field(formData, "personId", 40));
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  redirect(withMessage(back, "notice", `${result.name} taken off this project.`));
}

export async function removeProjectAction(formData: FormData) {
  await assertAgentMay("delete", "editorial");
  const ctx = await calendarAction("editorial.write", BOARD);
  const loaded = await ownProject(ctx, field(formData, "projectId", 40));
  await removeProject(scopeOf(ctx), loaded);
  redirect(withMessage(BOARD, "notice", `${loaded.promo.title} taken off the Calendar. Events and issues keep their dates.`));
}
