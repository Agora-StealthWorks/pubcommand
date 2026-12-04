import { appendOrgAudit, rawPrisma, withOrgContext, type Prisma } from "@pubcommand/db";
import { checkStageList, effectiveStages, mapStagesByName, type StageEdit, type StageRow } from "../../../../../modules/editorial/projects";

/**
 * Settings → Calendar → Promo project stages. A list is the organization default (brandId null) or a brand's own.
 * Every project's stage stays in its brand's effective list: removing a stage that live projects use needs a target
 * stage, and switching a brand between its own list and the default maps its projects' stages (by name, or as
 * picked). Projects taken off the Calendar (soft-deleted) are never asked about: they follow the target, or go to the
 * list's first stage. Each change locks the list it edits, so two saves never interleave.
 *
 * A project whose promo is still a draft never sits on the launch stage (reaching it is Go Live, go-live.ts): removing
 * a stage refuses the launch stage as the target for such projects, marking another stage as the launch stage is
 * refused while such projects sit on it, and switching lists puts them on the stage before the launch stage.
 */

type Tx = Prisma.TransactionClient;
type Needs = { id: string; name: string; projects: number }[];
export type StageResult = { ok: true; moved: number } | { ok: false; error: string; needsMapping?: Needs };

const STAGE_SELECT = { id: true, brandId: true, name: true, color: true, sortOrder: true, isLaunch: true, opensCopy: true, isClosed: true, autoAnalyze: true } as const;

/** A refusal with a plain message (rolls the transaction back). */
class Refused extends Error {}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

class NeedsMapping extends Error {
  constructor(readonly needs: Needs) {
    super("needs mapping");
  }
}

/** Lock one list (its stage rows) for the rest of the transaction and read it again. */
async function lockList(tx: Tx, organizationId: string, brandId: string | null): Promise<StageRow[]> {
  if (brandId) await tx.$queryRaw`SELECT id FROM promo_project_stages WHERE organization_id = ${organizationId}::uuid AND brand_id = ${brandId}::uuid FOR UPDATE`;
  else await tx.$queryRaw`SELECT id FROM promo_project_stages WHERE organization_id = ${organizationId}::uuid AND brand_id IS NULL FOR UPDATE`;
  return tx.promoProjectStage.findMany({ where: { organizationId, brandId }, select: STAGE_SELECT, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
}

/** Projects on these stages (live and taken off the Calendar). */
async function projectsOn(tx: Tx, organizationId: string, brandId: string | null, stageIds: string[]) {
  if (!stageIds.length) return [];
  // draft-promos: the projects' own promos, read for whether they are live yet (and their titles for the message).
  return tx.promoProject.findMany({ where: { organizationId, stageId: { in: stageIds }, ...(brandId ? { brandId } : {}) }, select: { id: true, stageId: true, deletedAt: true, promo: { select: { lifecycle: true, title: true } } } });
}

/** A project on the Calendar whose promo is not live yet. */
const notLive = (p: { deletedAt: Date | null; promo: { lifecycle: string } }) => !p.deletedAt && p.promo.lifecycle === "draft";

/** The stage a list switch puts a project on: never the launch stage while its promo is a draft (the stage before it). */
function safeStage<S extends { id: string; isLaunch: boolean }>(list: readonly S[], to: S, draft: boolean): S {
  if (!draft || !to.isLaunch) return to;
  const before = list[list.indexOf(to) - 1];
  if (!before) throw new Refused("The launch stage is the first stage of that list, so projects that aren't live yet have nowhere to go. Add a stage before it first.");
  return before;
}

type Move = { id: string; from: { id: string; name: string }; to: { id: string; name: string }; deleted: boolean };

/** Move projects; live projects' real changes go into their history. */
async function moveProjects(tx: Tx, input: { organizationId: string; actorId: string; moves: Move[]; why: string }) {
  const now = new Date();
  for (const m of input.moves) {
    if (m.from.id === m.to.id) continue;
    await tx.promoProject.updateMany({ where: { id: m.id }, data: { stageId: m.to.id, ...(m.deleted || m.from.name === m.to.name ? {} : { stageChangedAt: now, updatedById: input.actorId }) } });
    if (m.deleted || m.from.name === m.to.name) continue;
    await tx.promoProjectActivity.create({
      data: { organizationId: input.organizationId, projectId: m.id, kind: "stage_changed", field: "Stage", fromValue: m.from.name, toValue: m.to.name, note: input.why, actorId: input.actorId },
    });
  }
}

function plainError(error: unknown): string | null {
  const code = (error as { code?: string }).code;
  if (code === "P2002") return "Two stages have the same name, or more than one launches the promo. Reload the page and try again.";
  if (code === "P2003") return "Promo projects still use a stage you removed. Reload the page and try again.";
  if (code === "P2034") return "Someone else changed this list at the same time. Reload the page and try again.";
  return null;
}

/**
 * Save a whole list as the form posted it (in order). Rows with an id keep it (rename, recolor, flags); rows without
 * one are added; existing stages left out are removed, and live projects on them move to `targets[removedId]`.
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
  const keptIds = new Set(input.rows.map((r) => r.id).filter((id): id is string => Boolean(id)));

  try {
    const out = await withOrgContext(rawPrisma(), input.organizationId, async (tx) => {
      const current = await lockList(tx, input.organizationId, input.brandId);
      if (input.brandId && !current.length) return { error: "This brand uses the organization default list. Choose \"Use its own list\" first." };
      const currentIds = new Set(current.map((s) => s.id));
      if ([...keptIds].some((id) => !currentIds.has(id))) return { error: "The list changed while you were editing. Reload the page and try again." };
      const removed = current.filter((s) => !keptIds.has(s.id));
      const affected = await projectsOn(tx, input.organizationId, input.brandId, removed.map((s) => s.id));
      const target = (stageId: string) => (input.targets[stageId] && keptIds.has(input.targets[stageId]!) ? input.targets[stageId]! : null);
      const needs = removed.filter((s) => !target(s.id) && affected.some((p) => p.stageId === s.id && !p.deletedAt));
      if (needs.length) throw new NeedsMapping(needs.map((s) => ({ id: s.id, name: s.name, projects: affected.filter((p) => p.stageId === s.id && !p.deletedAt).length })));
      const launchRow = input.rows.find((r) => r.isLaunch) ?? null;
      const ontoLaunch = affected.filter((p) => notLive(p) && launchRow?.id && target(p.stageId) === launchRow.id).length;
      if (ontoLaunch) throw new Refused(`Pick another stage: ${ontoLaunch} ${plural(ontoLaunch, "project isn't", "projects aren't")} live yet, and the launch stage makes a promo live.`);
      if (launchRow?.id && !current.find((s) => s.id === launchRow.id)?.isLaunch) {
        const waiting = (await projectsOn(tx, input.organizationId, input.brandId, [launchRow.id])).filter(notLive);
        if (waiting.length) {
          const names = waiting.slice(0, 5).map((p) => `"${p.promo.title}"`).join(", ") + (waiting.length > 5 ? ` and ${waiting.length - 5} more` : "");
          throw new Refused(`"${launchRow.name}" can't become the launch stage while promos that aren't live yet sit on it: ${names}. Make them live or move them to another stage first.`);
        }
      }

      // Free the names and the launch flag first, so renames and swaps never trip the unique indexes.
      for (const s of current) await tx.promoProjectStage.updateMany({ where: { id: s.id }, data: { name: `~${s.id}`, isLaunch: false } });
      const newIds: string[] = [];
      for (const [index, row] of input.rows.entries()) {
        const data = { name: row.name, color: row.color, sortOrder: index, isLaunch: row.isLaunch, opensCopy: row.opensCopy, isClosed: row.isClosed, autoAnalyze: row.autoAnalyze };
        if (row.id) {
          await tx.promoProjectStage.updateMany({ where: { id: row.id }, data });
          newIds.push(row.id);
        } else newIds.push((await tx.promoProjectStage.create({ data: { organizationId: input.organizationId, brandId: input.brandId, ...data }, select: { id: true } })).id);
      }
      const byId = new Map(current.map((s) => [s.id, s]));
      const nameOf = (id: string) => input.rows[newIds.indexOf(id)]?.name ?? "";
      const firstId = newIds[0]!;
      const moves: Move[] = affected.map((p) => {
        const to = target(p.stageId) ?? firstId;
        return { id: p.id, from: { id: p.stageId, name: byId.get(p.stageId)?.name ?? "" }, to: { id: to, name: nameOf(to) }, deleted: Boolean(p.deletedAt) };
      });
      await moveProjects(tx, { organizationId: input.organizationId, actorId: input.actorId, moves, why: "Its stage was removed in Settings → Calendar." });
      if (removed.length) await tx.promoProjectStage.deleteMany({ where: { id: { in: removed.map((s) => s.id) } } });
      return { moved: moves.filter((m) => !m.deleted).length, removed: removed.length };
    });
    if ("error" in out) return { ok: false, error: out.error ?? "The list could not be saved." };
    await appendOrgAudit(input.organizationId, {
      actorId: input.actorId,
      action: "promo_project_stages.saved",
      targetType: "promo_project_stage",
      targetId: input.brandId ?? input.organizationId,
      metadata: { list: input.brandId ? "brand" : "organization_default", stages: input.rows.length, removed: out.removed, moved: out.moved },
    });
    return { ok: true, moved: out.moved };
  } catch (error) {
    if (error instanceof Refused) return { ok: false, error: error.message };
    if (error instanceof NeedsMapping) return { ok: false, error: `Pick where the projects in ${error.needs.map((n) => `"${n.name}"`).join(", ")} should go.`, needsMapping: error.needs };
    const message = plainError(error);
    if (message) return { ok: false, error: message };
    throw error;
  }
}

/** Give a brand its own list: a copy of the organization default. Its projects keep the same stage names. */
export async function adoptOwnStageList(input: { organizationId: string; brandId: string; actorId: string }): Promise<StageResult> {
  try {
    const moved = await withOrgContext(rawPrisma(), input.organizationId, async (tx) => {
      const defaults = await lockList(tx, input.organizationId, null);
      // Read again inside the transaction: a second click finds the list already there.
      if (await tx.promoProjectStage.count({ where: { organizationId: input.organizationId, brandId: input.brandId } })) return null;
      const made = [];
      for (const s of defaults) {
        made.push(
          await tx.promoProjectStage.create({
            data: { organizationId: input.organizationId, brandId: input.brandId, name: s.name, color: s.color, sortOrder: s.sortOrder, isLaunch: s.isLaunch, opensCopy: s.opensCopy, isClosed: s.isClosed, autoAnalyze: s.autoAnalyze },
            select: { id: true, name: true, isLaunch: true },
          }),
        );
      }
      const map = mapStagesByName(defaults, made);
      // draft-promos: the projects' own promos, read for whether they are live yet.
      const projects = await tx.promoProject.findMany({ where: { organizationId: input.organizationId, brandId: input.brandId }, select: { id: true, stageId: true, deletedAt: true, promo: { select: { lifecycle: true } } } });
      for (const p of projects) {
        const found = made.find((m) => m.id === map.get(p.stageId)) ?? made[0];
        if (!found) continue;
        const to = safeStage(made, found, notLive(p));
        await tx.promoProject.updateMany({ where: { id: p.id }, data: { stageId: to.id } });
      }
      return projects.length;
    });
    if (moved === null) return { ok: true, moved: 0 };
    await appendOrgAudit(input.organizationId, { actorId: input.actorId, action: "promo_project_stages.own_list", targetType: "promo_project_stage", targetId: input.brandId, metadata: { projects: moved } });
    return { ok: true, moved };
  } catch (error) {
    if (error instanceof Refused) return { ok: false, error: error.message };
    // Two clicks at once: the other one made the list.
    if ((error as { code?: string }).code === "P2002") return { ok: true, moved: 0 };
    const message = plainError(error);
    if (message) return { ok: false, error: message };
    throw error;
  }
}

/**
 * Put a brand back on the organization default list: its projects move to the default stage with the same name, or
 * the one picked in `picked` (own stage id → default stage id); then the brand's own stages are removed. Projects
 * already on a default stage stay; projects taken off the Calendar go to the first default stage when nothing matches.
 */
export async function adoptDefaultStageList(input: { organizationId: string; brandId: string; actorId: string; picked: Record<string, string> }): Promise<StageResult> {
  try {
    const moved = await withOrgContext(rawPrisma(), input.organizationId, async (tx) => {
      const own = await lockList(tx, input.organizationId, input.brandId);
      if (!own.length) return 0;
      const all = await tx.promoProjectStage.findMany({ where: { organizationId: input.organizationId }, select: STAGE_SELECT });
      const defaults = effectiveStages(all, null);
      const map = mapStagesByName(own, defaults, input.picked);
      const ownById = new Map(own.map((s) => [s.id, s]));
      const defById = new Map(defaults.map((s) => [s.id, s]));
      // draft-promos: the projects' own promos, read for whether they are live yet.
      const projects = (await tx.promoProject.findMany({ where: { organizationId: input.organizationId, brandId: input.brandId }, select: { id: true, stageId: true, deletedAt: true, promo: { select: { lifecycle: true } } } })).filter((p) =>
        ownById.has(p.stageId),
      );
      const missing = own.filter((s) => !map.get(s.id) && projects.some((p) => p.stageId === s.id && !p.deletedAt));
      if (missing.length) throw new NeedsMapping(missing.map((s) => ({ id: s.id, name: s.name, projects: projects.filter((p) => p.stageId === s.id && !p.deletedAt).length })));
      const first = defaults[0];
      if (!first) throw new Error("The organization has no default stage list.");
      const moves: Move[] = projects.map((p) => {
        const to = safeStage(defaults, defById.get(map.get(p.stageId) ?? "") ?? first, notLive(p));
        return { id: p.id, from: { id: p.stageId, name: ownById.get(p.stageId)!.name }, to: { id: to.id, name: to.name }, deleted: Boolean(p.deletedAt) };
      });
      // Same names move quietly; only real changes go into the history.
      await moveProjects(tx, { organizationId: input.organizationId, actorId: input.actorId, moves, why: "The brand went back to the organization's stage list." });
      await tx.promoProjectStage.deleteMany({ where: { organizationId: input.organizationId, brandId: input.brandId } });
      return moves.filter((m) => !m.deleted).length;
    });
    await appendOrgAudit(input.organizationId, { actorId: input.actorId, action: "promo_project_stages.default_list", targetType: "promo_project_stage", targetId: input.brandId, metadata: { projects: moved } });
    return { ok: true, moved };
  } catch (error) {
    if (error instanceof Refused) return { ok: false, error: error.message };
    if (error instanceof NeedsMapping) {
      return { ok: false, error: `Pick where the projects in ${error.needs.map((n) => `"${n.name}"`).join(", ")} should go in the organization's list.`, needsMapping: error.needs };
    }
    const message = plainError(error);
    if (message) return { ok: false, error: message };
    throw error;
  }
}
