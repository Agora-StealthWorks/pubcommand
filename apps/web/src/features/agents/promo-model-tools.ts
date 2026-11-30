import { appendPlatformAudit, tenantDb } from "@pubcommand/db";
import { after } from "next/server";
import { scoringState, startScoring } from "../promo-model/pipeline";
import { loadPromoModelView } from "../promo-model/view";
import type { CopyFactor, ScoringState } from "../promo-model/view-types";
import { agentCan, type AgentContext } from "./context";
import { platformOrganization } from "./insight-tools";
import { ToolError, UUID, str, type Tool } from "./tool-kit";

/**
 * Promo Model v1 for AI agents. `promo_model_get` reads a promo's prediction, copy factors, versions and codes (platform
 * callers and organization agents with promo.read; never sales or revenue). `promo_model_score` starts a Score now run
 * in the background: platform agents with "Can make admin changes" only, with a reason in the platform audit log.
 */

const TOP_FACTORS = 15;

const orgArg = {
  organization: { type: "string", description: "Platform only: the organization's slug or id (see list_organizations), or \"pubcommand-console\" for the console workspace. Organization agents leave it out." },
};

type Found = { organizationId: string; organizationName: string; brandId: string; promoId: string };

function promoIdOf(args: Record<string, unknown>, key = "promo_id"): string {
  const id = (str(args, key, 60) ?? "").trim().toLowerCase();
  if (!id) throw new ToolError(`${key} is required (see promo_search).`);
  if (!UUID.test(id)) throw new ToolError(`${key} must be a promo id from promo_search.`);
  return id;
}

/** The promo in the caller's organization (platform callers name it), checked against the brand when one is given. */
async function findPromo(ctx: AgentContext, args: Record<string, unknown>, promoId: string, permission: string | null): Promise<Found> {
  let org: { id: string; name: string };
  if (ctx.scope === "platform") org = await platformOrganization(args);
  else {
    const other = str(args, "organization", 100)?.trim().toLowerCase();
    if (other && other !== ctx.organization.slug.toLowerCase() && other !== ctx.organization.id) throw new ToolError("You can only read your own organization. Leave organization out.");
    org = { id: ctx.organization.id, name: ctx.organization.name };
  }
  const db = tenantDb(org.id);
  const promo = await db.promo.findFirst({ where: { id: promoId, deletedAt: null }, select: { id: true, brandId: true } });
  if (!promo) throw new ToolError(`No promo with that id in ${org.name}. Use promo_search.`);
  const wantedBrand = str(args, "brand", 100)?.trim().toLowerCase();
  if (wantedBrand) {
    const brand = await db.brand.findFirst({ where: { id: promo.brandId }, select: { id: true, name: true, slug: true } });
    if (!brand || ![brand.id, brand.slug.toLowerCase(), brand.name.toLowerCase()].includes(wantedBrand)) throw new ToolError("That promo is not in that brand.");
  }
  if (ctx.scope === "organization" && permission && !agentCan(ctx, permission, promo.brandId)) throw new ToolError(`You do not have permission for that (${permission}).`);
  return { organizationId: org.id, organizationName: org.name, brandId: promo.brandId, promoId: promo.id };
}

/** Factors that move the prediction first (a held rule with a direction), then gaps against the product's top third. */
function topFactors(factors: CopyFactor[]) {
  const weight = (f: CopyFactor) => (f.direction !== 0 ? 2 : 0) + (f.gap ? 1 : 0);
  return [...factors]
    .sort((a, b) => weight(b) - weight(a))
    .slice(0, TOP_FACTORS)
    .map((f) => ({ key: f.key, label: f.label, group: f.group, value: f.value, status: f.status, direction: f.direction === 1 ? "helps" : f.direction === -1 ? "hurts" : "neutral", gap: f.gap }));
}

export const PROMO_MODEL_TOOLS: Tool[] = [
  {
    name: "promo_model_get",
    title: "Promo Model: one promo's prediction",
    description:
      "The Promo Model v1 view of one promo: its prediction (band low/middle/high, percentile in its front-end or back-end bucket, the copy / product-average / head-to-head parts, pre_mail or backtest, late, model version and, once measured, where it actually landed), the scoring state, the breakdown (big idea, mechanism, offer...), the top 15 copy factors with their rule status and whether they help or hurt, the versions (label, status, band) and the codes. No copy text, sales or revenue.",
    inputSchema: {
      type: "object",
      properties: { ...orgArg, brand: { type: "string", description: "Optional brand id, slug or name the promo must be in." }, promo_id: { type: "string", description: "The promo's id (promo_search)." }, version_id: { type: "string", description: "Optional: a version's id, for its own prediction and factors. Default: the current version." } },
      required: ["promo_id"],
      additionalProperties: false,
    },
    readOnly: true,
    available: (ctx) => ctx.scope === "platform" || ctx.brands.some((brand) => agentCan(ctx, "promo.read", brand.id)),
    run: async (ctx, args) => {
      const found = await findPromo(ctx, args, promoIdOf(args), "promo.read");
      const versionId = str(args, "version_id", 60)?.trim().toLowerCase() || null;
      if (versionId && !UUID.test(versionId)) throw new ToolError("version_id must be a version id from this tool's versions.");
      const view = await loadPromoModelView(found.organizationId, found.brandId, found.promoId, versionId);
      if (!view) throw new ToolError("That promo no longer exists.");
      const p = view.prediction;
      return {
        data: {
          organization: found.organizationName,
          promo_id: view.promoId,
          headline: view.headline.headline,
          bucket: view.bucket,
          product: view.product,
          creative_code: view.creativeCode,
          mail_month: view.mailMonth ?? null,
          codes: view.codes,
          prediction: p
            ? {
                band: p.band,
                percentile: Math.round(p.percentile * 1000) / 10,
                bucket: p.bucket,
                mode: p.mode,
                context: p.backtest ? "backtest" : "pre_mail",
                late: p.late,
                model_version: p.modelVersion,
                scored_at: p.scoredAt,
                version: p.versionLabel,
                parts: p.parts.map((part) => ({ part: part.key, label: part.label, percentile: part.percentile == null ? null : Math.round(part.percentile * 1000) / 10, detail: part.detail })),
                result: p.result ? { pull_rank_pct: Math.round(p.result.pullRank * 1000) / 10, measured_at: p.result.measuredAt, landed_in_band: p.result.landedInBand } : null,
              }
            : null,
          scoring: view.scoring,
          can_score: view.canScore,
          breakdown: view.breakdown,
          copy_factors: topFactors(view.factors),
          factor_count: view.factors.length,
          versions: view.versions.map((v) => ({ id: v.id, label: v.label, status: v.status, primary: v.isPrimary, mail_month: v.mailMonth, band: v.predictionBand })),
          note: "Percentiles are 0-100 within the bucket. A backtest scores a promo that already mailed; only pre_mail predictions count in tracking.",
        },
        targetType: "promo",
        targetId: found.promoId,
      };
    },
  },
  {
    name: "promo_model_score",
    title: "Promo Model: score a promo now",
    description:
      "Platform agents with \"Can make admin changes\": start a Score now run of a promo (or one of its versions) in the background, like the Score now button. The pipeline decides pre_mail vs backtest (a promo that already mailed is a backtest). Returns at once with started true, or false when this promo is already being scored; read the result later with promo_model_get. Needs a reason (platform audit log).",
    inputSchema: {
      type: "object",
      properties: { ...orgArg, promo_id: { type: "string", description: "The promo's id (promo_search)." }, version_id: { type: "string", description: "Optional: the version to score. Default: the current version." }, reason: { type: "string", description: "Why (kept in the platform audit log)." } },
      required: ["organization", "promo_id", "reason"],
      additionalProperties: false,
    },
    readOnly: false,
    available: (ctx) => ctx.scope === "platform" && ctx.allowAdminActions,
    run: async (ctx, args) => {
      if (ctx.scope !== "platform" || !ctx.allowAdminActions) throw new ToolError('This platform agent cannot make admin changes (read-only). A super admin can turn on "Can make admin changes" in the console.');
      const reason = str(args, "reason", 500)?.trim();
      if (!reason || reason.length < 5) throw new ToolError("reason is required: say briefly why (it goes in the audit log).");
      const found = await findPromo(ctx, args, promoIdOf(args), null);
      const versionId = str(args, "version_id", 60)?.trim().toLowerCase() || null;
      if (versionId) {
        if (!UUID.test(versionId)) throw new ToolError("version_id must be a version id from promo_model_get.");
        const version = await tenantDb(found.organizationId).promoVersion.findFirst({ where: { id: versionId, promoId: found.promoId }, select: { id: true } });
        if (!version) throw new ToolError("That promo has no version with that id. See promo_model_get.");
      }
      const run = startScoring({ organizationId: found.organizationId, brandId: found.brandId, promoId: found.promoId, versionId, actorId: ctx.agent.userId, trigger: "score_now" });
      if (!run) {
        return { data: { started: false, state: scoringState(found.promoId) ?? ({ state: "running", step: "Scoring", startedAt: new Date().toISOString() } satisfies ScoringState), message: "This promo is already being scored. Check back with promo_model_get." }, targetType: "promo", targetId: found.promoId };
      }
      after(() => run.then(() => undefined));
      await appendPlatformAudit({
        actorId: ctx.agent.userId,
        action: "promo_model.score_requested",
        targetType: "promo",
        targetId: found.promoId,
        metadata: { organizationId: found.organizationId, versionId, reason, agent: ctx.agent.name, owner: ctx.agent.ownerUserId } as never,
      });
      const state = scoringState(found.promoId);
      return {
        data: { started: true, state: state?.state === "running" ? state : { state: "running", step: "Starting", startedAt: new Date().toISOString() }, message: "Scoring started in the background: it takes a few minutes. Read the result with promo_model_get." },
        targetType: "promo",
        targetId: found.promoId,
      };
    },
  },
];
