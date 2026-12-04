import { calendarPage } from "../calendar/context";
import { loadProject } from "./data";
import { draftAccess, holdsViewAll, type DraftAccessReason } from "./draft-access";

/**
 * The project page, draft page and file download: the viewer's Calendar context, the project (in the current brand)
 * and whether they may read its drafts (draft-access.ts). Null when the viewer may not read the Calendar or the
 * project is not in the current brand.
 */
export async function draftViewer(slug: string, projectId: string): Promise<{ ctx: NonNullable<Awaited<ReturnType<typeof calendarPage>>>; loaded: NonNullable<Awaited<ReturnType<typeof loadProject>>>; access: DraftAccessReason } | null> {
  const ctx = await calendarPage(slug);
  if (!ctx) return null;
  const loaded = await loadProject(ctx.resolved.id, projectId);
  if (!loaded || loaded.project.brandId !== ctx.brand.id) return null;
  return { ctx, loaded, access: draftAccess({ userId: ctx.effectiveUserId, viewAll: holdsViewAll(ctx.subject, ctx.scope), project: loaded.project }) };
}
