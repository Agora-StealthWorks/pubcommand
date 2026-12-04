import { appendOrgAudit, rawPrisma, withOrgContext, type Prisma } from "@pubcommand/db";
import { checkStageList, effectiveStages, mapStagesByName, type StageEdit } from "../../../../../modules/editorial/projects";
import { loadStageRows } from "./data";

/**
 * Settings → Calendar → Promo project stages. A list is the organization default (brandId null) or a brand's own.
 * Every project's stage stays in its brand's effective list: removing a stage that projects use needs a target stage,
 * and switching a brand between its own list and the default maps its projects' stages (by name, or as picked).
 */

type Tx = Prisma.TransactionClient;
export type StageResult = { ok: true; moved: number } | { ok: false; error: string; needsMapping?: { id: string; name: string; projects: number }[] };

/** Projects that read this list: every project of the brand (own list), or of each brand without its own (default). */
async function projectsOnList(tx: Tx, organizationId: string, brandId: string | null, stageIds: string[]): Promise<{ id: string; stageId: string }[]> {
  if (!stageIds.length) return [];
  return tx.promoProject.findMany({ where: { organizationId, stageId: { in: stageIds }, ...(brandId ? { brandId } : {}) }, select: { id: true, stageId: true } });
}

async function moveProjects(tx: Tx, input: { organizationId: string; actorId: string; moves: { id: string; from: { id: string; name: string }; to: { id: string; name: string } }[]; why: string }) {
  const now = new Date();
  for (const m of input.moves) {
    if (m.from.id === m.to.id) continue;
    await tx.promoProject.updateMany({ where: { id: m.id }, data: { stageId: m.to.id, stageChangedAt: now, updatedById: input.actorId } });
    await tx.promoProjectActivity.create({
      data: { organizationId: input.organizationId, projectId: m.id, kind: "stage_changed", field: "Stage", fromValue: m.from.name, toValue: m.to.name, note: input.why, actorId: input.actorId },
    });
  }
}

/**
 * Save a whole list as the form posted it (in order). Rows with an id keep it (rename, recolor, flags); rows without
 * one are added; existing stages left out are removed, and projects on them move to `targets[removedId]`.
 */
export async function saveStageList(input: {
  organizationId: string;
  brandId: string | null;
  actorId: string;
  rows: (Omit<StageEdit, "id"> & { id: string | null })[];
  targets: Record<string, string>;
}): Promise<StageResult> {
  const problem = checkStageList(input.rows);
  if (problem) return { ok: false, error: problem };
  const all = await loadStageRows(input.organizationId);
  const current = all.filter((s) => s.brandId === input.brandId);
  if (input.brandId && !current.length) return { ok: false, error: "This brand uses the organization default list. Choose \"Use its own list\" first." };
  const currentIds = new Set(current.map((s) => s.id));
  if (input.rows.some((r) => r.id && !currentIds.has(r.id))) return { ok: false, error: "The list changed while you were editing. Reload the page and try again." };
  const keptIds = new Set(input.rows.map((r) => r.id).filter((id): id is string => Boolean(id)));
  const removed = current.filter((s) => !keptIds.has(s.id));

  try {
    const moved = await withOrgContext(rawPrisma(), input.organizationId, async (tx) => {
      // A project's stage is always in its brand's effective list, so the projects on a removed stage are the ones
      // that read this list.
      const affected = await projectsOnList(tx, input.organizationId, input.brandId, removed.map((s) => s.id));
      const needs = removed.filter((s) => affected.some((p) => p.stageId === s.id) && !(input.targets[s.id] && keptIds.has(input.targets[s.id]!)));
      if (needs.length) {
        throw Object.assign(new Error("needs"), {
          needs: needs.map((s) => ({ id: s.id, name: s.name, projects: affected.filter((p) => p.stageId === s.id).length })),
        });
      }
      // Free the names and the launch flag first, so renames and swaps never trip the unique indexes.
      for (const s of current) await tx.promoProjectStage.updateMany({ where: { id: s.id }, data: { name: `~${s.id}`, isLaunch: false } });
      for (const [index, row] of input.rows.entries()) {
        const data = { name: row.name, color: row.color, sortOrder: index, isLaunch: row.isLaunch, opensCopy: row.opensCopy, isClosed: row.isClosed, autoAnalyze: row.autoAnalyze };
        if (row.id) await tx.promoProjectStage.updateMany({ where: { id: row.id }, data });
        else await tx.promoProjectStage.create({ data: { organizationId: input.organizationId, brandId: input.brandId, ...data } });
      }
      const byId = new Map(current.map((s) => [s.id, s]));
      const moves = affected.map((p) => {
        const to = byId.get(input.targets[p.stageId]!)!;
        return { id: p.id, from: { id: p.stageId, name: byId.get(p.stageId)!.name }, to: { id: to.id, name: input.rows.find((r) => r.id === to.id)!.name } };
      });
      await moveProjects(tx, { organizationId: input.organizationId, actorId: input.actorId, moves, why: "Its stage was removed in Settings → Calendar." });
      if (removed.length) await tx.promoProjectStage.deleteMany({ where: { id: { in: removed.map((s) => s.id) } } });
      return moves.length;
    });
    await appendOrgAudit(input.organizationId, {
      actorId: input.actorId,
      action: "promo_project_stages.saved",
      targetType: "promo_project_stage",
      targetId: input.brandId ?? input.organizationId,
      metadata: { list: input.brandId ? "brand" : "organization_default", stages: input.rows.length, removed: removed.length, moved },
    });
    return { ok: true, moved };
  } catch (error) {
    const needs = (error as { needs?: { id: string; name: string; projects: number }[] }).needs;
    if (needs) return { ok: false, error: `Pick where the projects in ${needs.map((n) => `"${n.name}"`).join(", ")} should go.`, needsMapping: needs };
    if ((error as { code?: string }).code === "P2002") return { ok: false, error: "Two stages have the same name, or more than one launches the promo." };
    throw error;
  }
}

/** Give a brand its own list: a copy of the organization default. Its projects keep the same stage names. */
export async function adoptOwnStageList(input: { organizationId: string; brandId: string; actorId: string }): Promise<StageResult> {
  const all = await loadStageRows(input.organizationId);
  if (all.some((s) => s.brandId === input.brandId)) return { ok: true, moved: 0 };
  const defaults = effectiveStages(all, null);
  const moved = await withOrgContext(rawPrisma(), input.organizationId, async (tx) => {
    const made = [];
    for (const s of defaults) {
      made.push(
        await tx.promoProjectStage.create({
          data: { organizationId: input.organizationId, brandId: input.brandId, name: s.name, color: s.color, sortOrder: s.sortOrder, isLaunch: s.isLaunch, opensCopy: s.opensCopy, isClosed: s.isClosed, autoAnalyze: s.autoAnalyze },
          select: { id: true, name: true },
        }),
      );
    }
    const map = mapStagesByName(defaults, made);
    const projects = await tx.promoProject.findMany({ where: { organizationId: input.organizationId, brandId: input.brandId }, select: { id: true, stageId: true } });
    const now = new Date();
    for (const p of projects) {
      const to = map.get(p.stageId);
      if (to) await tx.promoProject.updateMany({ where: { id: p.id }, data: { stageId: to, stageChangedAt: now } });
    }
    return projects.length;
  });
  await appendOrgAudit(input.organizationId, { actorId: input.actorId, action: "promo_project_stages.own_list", targetType: "promo_project_stage", targetId: input.brandId, metadata: { projects: moved } });
  return { ok: true, moved };
}

/**
 * Put a brand back on the organization default list: its projects move to the default stage with the same name, or
 * the one picked in `picked` (own stage id → default stage id); then the brand's own stages are removed.
 */
export async function adoptDefaultStageList(input: { organizationId: string; brandId: string; actorId: string; picked: Record<string, string> }): Promise<StageResult> {
  const all = await loadStageRows(input.organizationId);
  const own = all.filter((s) => s.brandId === input.brandId);
  if (!own.length) return { ok: true, moved: 0 };
  const defaults = effectiveStages(all, null);
  const map = mapStagesByName(own, defaults, input.picked);
  try {
    const moved = await withOrgContext(rawPrisma(), input.organizationId, async (tx) => {
      const projects = await tx.promoProject.findMany({ where: { organizationId: input.organizationId, brandId: input.brandId }, select: { id: true, stageId: true } });
      const missing = own.filter((s) => !map.get(s.id) && projects.some((p) => p.stageId === s.id));
      if (missing.length) throw Object.assign(new Error("needs"), { needs: missing.map((s) => ({ id: s.id, name: s.name, projects: projects.filter((p) => p.stageId === s.id).length })) });
      const ownById = new Map(own.map((s) => [s.id, s]));
      const defById = new Map(defaults.map((s) => [s.id, s]));
      const moves = projects.map((p) => {
        const to = defById.get(map.get(p.stageId)!)!;
        return { id: p.id, from: { id: p.stageId, name: ownById.get(p.stageId)!.name }, to: { id: to.id, name: to.name } };
      });
      // Same names move quietly; only real changes go into the history.
      await moveProjects(tx, { organizationId: input.organizationId, actorId: input.actorId, moves: moves.filter((m) => m.from.name !== m.to.name), why: "The brand went back to the organization's stage list." });
      for (const m of moves.filter((x) => x.from.name === x.to.name)) await tx.promoProject.updateMany({ where: { id: m.id }, data: { stageId: m.to.id } });
      await tx.promoProjectStage.deleteMany({ where: { organizationId: input.organizationId, brandId: input.brandId } });
      return moves.length;
    });
    await appendOrgAudit(input.organizationId, { actorId: input.actorId, action: "promo_project_stages.default_list", targetType: "promo_project_stage", targetId: input.brandId, metadata: { projects: moved } });
    return { ok: true, moved };
  } catch (error) {
    const needs = (error as { needs?: { id: string; name: string; projects: number }[] }).needs;
    if (needs) return { ok: false, error: `Pick where the projects in ${needs.map((n) => `"${n.name}"`).join(", ")} should go in the organization's list.`, needsMapping: needs };
    throw error;
  }
}
