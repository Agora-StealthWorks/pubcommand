import { appendPlatformAudit } from "@pubcommand/db";
import { applyDedupe, jevSameCreative, planDedupe, summarizePlan } from "../promo-model/dedupe";
import { ToolError, oneOf, str, type Tool } from "./tool-kit";

/**
 * `promo_dedupe`: one promo, one row (docs/PROMO-MODEL.md). Platform agents with "Can make admin changes" only
 * (never BrainChat: it is not read-only). dry_run returns the plan (counts, up to 300 lines and plan_hash);
 * apply needs that plan_hash, plans again and applies only when nothing changed since. Both are audited.
 */
export const PROMO_DEDUPE_TOOLS: Tool[] = [
  {
    name: "promo_dedupe",
    title: "Promos: remove duplicate promos",
    description:
      'Platform agents with "Can make admin changes": clean up duplicate promos so one real promo is one row. mode "dry_run" returns the plan: console copies folded into their originals, The Oxford Club / Monument Traders Alliance promos moved from the console into The Oxford Group (or merged into the same promo already there), exact duplicates folded, near duplicates flagged for review (never merged), and ownership (external market promos stay in the console). It returns counts, up to 300 lines and plan_hash. mode "apply" needs plan_hash from the dry run: it plans again and applies only when the plan is unchanged. Merged promos are soft-deleted and their old links lead to the winner. Needs a reason (platform audit log).',
    inputSchema: {
      type: "object",
      properties: {
        mode: { type: "string", enum: ["dry_run", "apply"], description: "dry_run (read-only plan) or apply." },
        plan_hash: { type: "string", description: "apply: the plan_hash the dry run returned." },
        reason: { type: "string", description: "Why (kept in the platform audit log)." },
      },
      required: ["mode", "reason"],
      additionalProperties: false,
    },
    readOnly: false,
    available: (ctx) => ctx.scope === "platform" && ctx.allowAdminActions,
    run: async (ctx, args) => {
      if (ctx.scope !== "platform" || !ctx.allowAdminActions) throw new ToolError('This platform agent cannot make admin changes (read-only). A super admin can turn on "Can make admin changes" in the console.');
      const mode = oneOf(args, "mode", ["dry_run", "apply"] as const);
      if (!mode) throw new ToolError('mode is required: "dry_run" or "apply".');
      const reason = str(args, "reason", 500)?.trim();
      if (!reason || reason.length < 5) throw new ToolError("reason is required: say briefly why (it goes in the audit log).");
      // Only the console workspace and The Oxford Group; no Jev while planning (the hash must not depend on it).
      const plan = await planDedupe({ consoleAndOwnerOnly: true, judge: null });
      const audit = { agent: ctx.agent.name, owner: ctx.agent.ownerUserId, reason, planHash: plan.hash, counts: plan.counts };
      if (mode === "dry_run") {
        await appendPlatformAudit({ actorId: ctx.agent.userId, action: "promo.dedupe_planned", targetType: "promo", targetId: null, metadata: audit as never });
        return { data: { ...summarizePlan(plan), note: 'Nothing changed. To apply, call again with mode "apply" and this plan_hash.' }, targetType: "promo" };
      }
      const wanted = str(args, "plan_hash", 100)?.trim().toLowerCase();
      if (!wanted) throw new ToolError('plan_hash is required for apply: run mode "dry_run" first.');
      if (wanted !== plan.hash) throw new ToolError("The plan changed since the dry run (promos were added, changed or already cleaned up). Run dry_run again and check the new plan.");
      const result = await applyDedupe(plan, { actorId: ctx.agent.userId, reason, judge: jevSameCreative });
      await appendPlatformAudit({ actorId: ctx.agent.userId, action: "promo.dedupe_applied", targetType: "promo", targetId: null, metadata: { ...audit, done: result.done, skipped: result.skipped, failed: result.failed } as never });
      return { data: { plan_hash: plan.hash, ...result, errors: result.errors.slice(0, 20), conflicts: result.conflicts.slice(0, 50) }, targetType: "promo" };
    },
  },
];
