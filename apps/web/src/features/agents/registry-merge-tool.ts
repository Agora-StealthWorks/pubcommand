import { ispyDb } from "../ispy/db";
import { mergePublishers, planPublisherMerge } from "../ispy/merge";
import { scheduleRecordNotes } from "../publications/brain-notes";
import { ToolError, str, uuid, type Tool } from "./tool-kit";

/**
 * `registry_merge_publishers`: fold one Publications-registry publisher into another (the console's Merge, features/ispy
 * merge.ts mergePublishers). Platform agents with "Can make admin changes" only. dry_run (the default) reports what
 * would move; a real run merges: the loser is soft-deleted (never a hard delete or cascade), its name becomes an alias of
 * the survivor, its brands, publications, lists, gurus and promos (promos.publisher_ref_id) move across, the platform
 * audit log records it, the registry cache is cleared and Brain notes are scheduled for both records.
 */

/** A live publisher by id, or by exact name or alias (case-insensitive). Refuses an ambiguous name. */
async function findPublisher(args: Record<string, unknown>, side: "from" | "into"): Promise<{ id: string; name: string }> {
  const id = uuid(args, `${side}_publisher_id`, false);
  const name = str(args, `${side}_name`, 200)?.trim();
  if (!id && !name) throw new ToolError(`Give ${side}_publisher_id or ${side}_name.`);
  return ispyDb(async (tx) => {
    if (id) {
      const row = await tx.ispyPublisher.findFirst({ where: { id, deletedAt: null }, select: { id: true, name: true } });
      if (!row) throw new ToolError(`No live publisher has id ${id}.`);
      return row;
    }
    const byName = await tx.ispyPublisher.findMany({ where: { deletedAt: null, name: { equals: name!, mode: "insensitive" } }, select: { id: true, name: true } });
    const rows = byName.length
      ? byName
      : (await tx.ispyPublisher.findMany({ where: { deletedAt: null }, select: { id: true, name: true, aliases: true } })).filter((p) => p.aliases.some((a) => a.trim().toLowerCase() === name!.toLowerCase()));
    if (!rows.length) throw new ToolError(`No live publisher is named "${name}" (name or alias). Use list_publications or the console's Publications to find it.`);
    if (rows.length > 1) throw new ToolError(`"${name}" matches ${rows.length} publishers (${rows.map((r) => `${r.name} ${r.id}`).join("; ")}). Pass ${side}_publisher_id.`);
    return { id: rows[0]!.id, name: rows[0]!.name };
  });
}

export const REGISTRY_MERGE_TOOLS: Tool[] = [
  {
    name: "registry_merge_publishers",
    title: "Publications: merge two publishers",
    description:
      'Platform agents with "Can make admin changes": merge a duplicate publisher in the Publications registry INTO the one to keep. Name each by id (from_publisher_id, into_publisher_id) or by exact name or alias (from_name, into_name). dry_run (default true) reports what would move: brands, publications, lists, gurus, promos (publisher_ref_id), mail, and the aliases the survivor gains. With dry_run false it merges: the loser is soft-deleted (never hard-deleted), its name becomes an alias of the survivor, everything above moves across, it is audited with your reason, the registry cache is cleared and Brain notes are refreshed for both. Needs a reason.',
    inputSchema: {
      type: "object",
      properties: {
        from_publisher_id: { type: "string", description: "The duplicate to fold in (removed after the merge)." },
        from_name: { type: "string", description: "Or its exact name or alias." },
        into_publisher_id: { type: "string", description: "The publisher to keep." },
        into_name: { type: "string", description: "Or its exact name or alias." },
        reason: { type: "string", description: "Why (kept in the platform audit log)." },
        dry_run: { type: "boolean", description: "true (default): report only. false: merge." },
      },
      required: ["reason"],
      additionalProperties: false,
    },
    readOnly: false,
    available: (ctx) => ctx.scope === "platform" && ctx.allowAdminActions,
    run: async (ctx, args) => {
      if (ctx.scope !== "platform" || !ctx.allowAdminActions) throw new ToolError('This platform agent cannot make admin changes (read-only). A super admin can turn on "Can make admin changes" in the console.');
      const reason = str(args, "reason", 500)?.trim();
      if (!reason || reason.length < 5) throw new ToolError("reason is required: say briefly why (it goes in the audit log).");
      if (args.dry_run !== undefined && typeof args.dry_run !== "boolean") throw new ToolError("dry_run must be true or false.");
      const dryRun = args.dry_run !== false;
      const from = await findPublisher(args, "from");
      const into = await findPublisher(args, "into");
      if (from.id === into.id) throw new ToolError("from and into are the same publisher.");
      const plan = await planPublisherMerge(from.id, into.id);
      if ("error" in plan) throw new ToolError(plan.error);
      if (dryRun) {
        return { data: { dry_run: true, plan, note: "Nothing changed. Call again with dry_run false to merge." }, targetType: "ispy_publisher", targetId: into.id };
      }
      // Audited by mergePublishers (ispy.publisher.merged, with the reason and the agent).
      const result = await mergePublishers(from.id, into.id, ctx.agent.userId, { why: "agent", reason, agent: ctx.agent.name });
      if ("error" in result) throw new ToolError(result.error);
      for (const id of [into.id, from.id]) scheduleRecordNotes("ispy_publisher", id);
      return {
        data: { merged: true, from: plan.from, into: plan.into, aliases_added: plan.aliasesAdded, moved: { ...result.moved, brands: plan.brands, lists: plan.lists }, inboxes_deleted: result.inboxesDeleted },
        targetType: "ispy_publisher",
        targetId: into.id,
      };
    },
  },
];
