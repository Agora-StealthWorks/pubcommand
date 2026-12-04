import { NOT_DRAFT_PROMO, platformTx, rawPrisma, tenantDb } from "@pubcommand/db";
import { computeStats, statsByPeriod, todayNY, type Stats } from "../../../../../modules/performance/record-stats";
import { TIER_LABELS, type TierKey } from "../../../../../modules/promo-studio/performance";
import { analysisDigest } from "../../../../../modules/promo-studio/stored";
import { CONSOLE_ORG_SLUG } from "@/lib/console-workspace";
import { searchMainNotes } from "../main-brain/notes";
import { normalizeCode } from "../../../../../modules/promo-studio/performance";
import { NO_FILTERS, brandDirectoryRows, mailDateJson, filterRows, loadCurrentPulls, pullFor, type DirectoryRow } from "../promo-model/directory";
import { loadPromoModelView } from "../promo-model/view";
import { OWNER_VISIBLE } from "../promo-model/visibility";
import { currentAnalysisRow } from "../promos/current";
import { latestResults, listPerformance } from "../promos/insights";
import { FILTER_KEYS, GROUPS, MARKETS, PUB_TYPES, parseView, salesBreakdown, salesReport, type Group } from "../reporting/queries";
import { mailingsReport, parseMailView } from "../mailings/queries";
import { loadSend } from "../mailings/send";
import { MAIL_FILTERS, MAIL_GROUPS, MAIL_SORTS } from "../mailings/view-options";
import { brandServices, statInput, tradesFor, trackedEntries } from "../trackrecord/record/data";
import { agentCan, pickBrand, type AgentContext } from "./context";
import { movingFactors, pct100, predictionJson, pullJson, registryJson, tierLabelOfRank } from "./promo-model-json";
import { ToolError, UUID, date, limit, oneOf, str, type Tool } from "./tool-kit";

/**
 * Read-only "insight" tools over the apps' data: Track Record (publication records), the Promo
 * Analyzer (promos with their Promo Model v1 prediction and same-list results) and, for platform callers only, Agora sales (Reporting).
 * Organization agents read their own organization with their own permissions; platform callers
 * (platform agents, console BrainChat) name an organization.
 */

const orgArgs = {
  organization: { type: "string", description: "Platform only: the organization's slug or id (see list_organizations), or \"pubcommand-console\" for the console workspace, which holds the 114 OxfordHub analyzer promos and all promo results (the Promos tools). Organization agents leave it out." },
  brand: { type: "string", description: "Brand id, slug or name. Default: the first brand." },
};

type Target = { organizationId: string; organizationName: string; brandId: string; brandName: string };

/** Platform callers: the organization named by `organization` (slug or id, or "pubcommand-console" for the console workspace). */
export async function platformOrganization(args: Record<string, unknown>): Promise<{ id: string; name: string }> {
  const wanted = (str(args, "organization", 100) ?? "").trim().toLowerCase();
  if (!wanted) throw new ToolError("organization is required (slug or id). Call list_organizations.");
  // The console workspace is readable by name only: it holds the OxfordHub analyzer promos and all promo results.
  const consoleWanted = wanted === CONSOLE_ORG_SLUG || wanted === "console";
  const org = await rawPrisma().organization.findFirst({
    where: consoleWanted ? { deletedAt: null, slug: CONSOLE_ORG_SLUG } : { deletedAt: null, NOT: { slug: CONSOLE_ORG_SLUG }, OR: [{ slug: wanted }, ...(UUID.test(wanted) ? [{ id: wanted }] : [])] },
    select: { id: true, name: true },
  });
  if (!org) throw new ToolError(`No organization "${wanted}". Call list_organizations.`);
  return org;
}

async function target(ctx: AgentContext, args: Record<string, unknown>, permission: string): Promise<Target> {
  if (ctx.scope === "platform") {
    const org = await platformOrganization(args);
    const brands = await tenantDb(org.id).brand.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, slug: true } });
    const w = str(args, "brand", 100)?.trim().toLowerCase();
    const brand = w ? brands.find((b) => b.id === w || b.slug.toLowerCase() === w || b.name.toLowerCase() === w) : brands[0];
    if (!brand) throw new ToolError(w ? `No brand "${w}" in ${org.name}. Brands: ${brands.map((b) => b.name).join(", ") || "none"}.` : `${org.name} has no brands.`);
    return { organizationId: org.id, organizationName: org.name, brandId: brand.id, brandName: brand.name };
  }
  const other = str(args, "organization", 100)?.trim().toLowerCase();
  if (other && other !== ctx.organization.slug.toLowerCase() && other !== ctx.organization.id) throw new ToolError("You can only read your own organization. Leave organization out.");
  // No brand named: the first brand this agent may read.
  const brand = args.brand ? pickBrand(ctx, args.brand) : (ctx.brands.find((b) => agentCan(ctx, permission, b.id)) ?? null);
  if (!brand) throw new ToolError(args.brand ? "No brand with that id, slug or name. Call list_brands." : `You cannot read this app in any brand (${permission}).`);
  if (!agentCan(ctx, permission, brand.id)) throw new ToolError(`You do not have permission for that (${permission}).`);
  return { organizationId: ctx.organization.id, organizationName: ctx.organization.name, brandId: brand.id, brandName: brand.name };
}

/** Platform callers, or organization callers who may read the app for some brand. */
const readableFor = (permission: string) => (ctx: AgentContext) => ctx.scope === "platform" || ctx.brands.some((brand) => agentCan(ctx, permission, brand.id));

const pct = (v: number | null | undefined) => (v == null ? null : Math.round(v * 1000) / 10);
const statsJson = (s: Stats) => ({
  opened: s.opened,
  closed: s.closed,
  winners: s.winners,
  win_rate_pct: pct(s.winRate),
  avg_return_pct: pct(s.avgReturn),
  weighted_avg_return_pct: pct(s.weightedAvgReturn),
  avg_days_held: s.avgDaysHeld == null ? null : Math.round(s.avgDaysHeld),
  benchmark_avg_return_pct: pct(s.benchAvgReturn),
  best: s.best ? { ...s.best, returnPct: pct(s.best.returnPct) } : null,
});
const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const tierLabel = (tier: string | null | undefined) => (tier ? (TIER_LABELS[tier as TierKey] ?? tier) : null);

const TRACK_RECORD_TOOLS: Tool[] = [
  {
    name: "track_record_publications",
    title: "Track Record: publications",
    description:
      "A brand's tracked publications (Track Record) with their record: trades opened and closed, win rate, average and weighted return, days held, benchmark and best trade, this week, last week, month to date, year to date and since inception. Returns are percentages.",
    inputSchema: { type: "object", properties: { ...orgArgs }, additionalProperties: false },
    effect: "read",
    available: readableFor("performance.read"),
    run: async (ctx, args) => {
      const t = await target(ctx, args, "performance.read");
      const entries = trackedEntries(await brandServices(t.organizationId, t.brandId));
      const trades = await tradesFor(t.organizationId, entries.map((e) => e.service.id));
      const today = todayNY();
      const publications = entries.map((e) => {
        const rows = trades.get(e.service.id) ?? [];
        const periods = statsByPeriod(rows.map(statInput), today);
        return {
          code: e.publication.code,
          name: e.publication.name,
          kind: e.service.kind,
          open_positions: rows.filter((r) => r.status === "OPEN").length,
          record: Object.fromEntries(Object.entries(periods).map(([key, stats]) => [key, statsJson(stats)])),
        };
      });
      return { data: { organization: t.organizationName, brand: t.brandName, today, publications } };
    },
  },
  {
    name: "track_record_trades",
    title: "Track Record: trades",
    description:
      "Trades of one tracked publication (by pub code), newest first, with a summary of the filtered trades. Filter by status (OPEN or CLOSED), closed (or opened) from/to dates (YYYY-MM-DD) and symbol. Returns are percentages.",
    inputSchema: {
      type: "object",
      properties: {
        ...orgArgs,
        publication: { type: "string", description: "The publication's pub code (e.g. XAI) or name." },
        status: { type: "string", enum: ["OPEN", "CLOSED"] },
        from: { type: "string", description: "YYYY-MM-DD: closed (open trades: opened) on or after." },
        to: { type: "string", description: "YYYY-MM-DD: closed (open trades: opened) on or before." },
        symbol: { type: "string" },
        limit: { type: "integer", minimum: 1, maximum: 100, description: "Trades to list (default 50); the summary covers every matching trade." },
      },
      required: ["publication"],
      additionalProperties: false,
    },
    effect: "read",
    available: readableFor("performance.read"),
    run: async (ctx, args) => {
      const t = await target(ctx, args, "performance.read");
      const wanted = (str(args, "publication", 200) ?? "").trim().toLowerCase();
      const entries = trackedEntries(await brandServices(t.organizationId, t.brandId, { includeInactive: true }));
      const entry = entries.find((e) => e.publication.code.toLowerCase() === wanted || e.publication.name.toLowerCase() === wanted);
      if (!entry) throw new ToolError(`No tracked publication "${wanted}" in ${t.brandName}. Tracked: ${entries.map((e) => `${e.publication.code} (${e.publication.name})`).join(", ") || "none"}.`);
      const status = oneOf(args, "status", ["OPEN", "CLOSED"] as const);
      const from = date(args, "from");
      const to = date(args, "to");
      const symbol = str(args, "symbol", 40)?.trim().toUpperCase();
      const all = (await tradesFor(t.organizationId, [entry.service.id])).get(entry.service.id) ?? [];
      const rows = all.filter((r) => {
        if (status && r.status !== status) return false;
        if (symbol && r.symbol.toUpperCase() !== symbol && r.underlying.toUpperCase() !== symbol) return false;
        const when = r.closeDate ?? r.openDate;
        if (from && when < from) return false;
        if (to && when > to) return false;
        return true;
      });
      return {
        data: {
          publication: `${entry.publication.code} · ${entry.publication.name}`,
          matching: rows.length,
          summary: statsJson(computeStats(rows.map(statInput))),
          trades: rows.slice(0, limit(args, 50)).map((r) => ({
            name: r.name,
            symbol: r.symbol,
            side: r.side,
            asset: r.assetType,
            status: r.status,
            opened: day(r.openDate),
            closed: day(r.closeDate),
            entry: r.entryPrice,
            exit: r.exitPrice,
            return_pct: pct(r.returnPct),
            days: r.holdDays,
            editor: r.editor,
            portfolio: r.portfolio || null,
          })),
        },
      };
    },
  },
];

/** Rows of a list, best result first: tier rank, then pull rank. */
const byPullRank = (a: DirectoryRow, b: DirectoryRow) => (b.pull?.rank ?? -1) - (a.pull?.rank ?? -1);
const mailMonthOf = (r: DirectoryRow) => r.mailDate?.value.slice(0, 7) ?? null;
const predictedJson = (r: DirectoryRow) => (r.prediction ? { band: r.prediction.band, percentile: pct100(r.prediction.percentile), context: r.prediction.backtest ? "backtest" : "pre_mail" } : null);

/** Legacy Promo Analyzer fields (the retired 1-10 score and the star), for the promos given. */
async function legacyFields(organizationId: string, ids: string[]) {
  if (!ids.length) return new Map<string, { score: number | null; star: boolean }>();
  const rows = await tenantDb(organizationId).promo.findMany({ where: { ...NOT_DRAFT_PROMO, id: { in: ids } }, select: { id: true, effectivenessScore: true, isBestPerformer: true } });
  return new Map(rows.map((r) => [r.id, { score: r.effectivenessScore, star: r.isBestPerformer }]));
}

/** Imported IRIS results (Promo Analyzer → Results), minus rows linked to merged promos. Shown as before. */
async function irisResults(organizationId: string, brandId: string, type: string | undefined, platform: boolean) {
  const db = tenantDb(organizationId);
  const [rows, merged, hidden] = await Promise.all([
    listPerformance(organizationId, brandId),
    // draft-promos: an exclusion list (merged promos); drafts are excluded by the next query
    db.promo.findMany({ where: { brandId, NOT: { mergedIntoId: null } }, select: { id: true } }),
    // Rows of draft promos are never shown; an organization agent never sees rows of "Platform admins only" promos.
    db.promo.findMany({ where: { brandId, OR: [{ lifecycle: "draft" }, ...(platform ? [] : [{ visibility: "platform" }])] }, select: { id: true } }),
  ]);
  const mergedIds = new Set([...merged, ...hidden].map((m) => m.id));
  return rows.filter((r) => (!type || (r.sheetType ?? "").toLowerCase().includes(type)) && !(r.promoId && mergedIds.has(r.promoId)));
}

const LEGACY_NOTE = "Retired: the old Promo Analyzer 1-10 review (8 sub-scores). New analyses no longer produce it; use prediction and results instead.";

const PROMO_TOOLS: Tool[] = [
  {
    name: "promo_search",
    title: "Promo Analyzer: find promos",
    description:
      "A brand's promos (merged duplicates left out), newest first. Each row: predicted (Promo Model v1 band low/middle/high, percentile 0-100 in its front-end or back-end bucket, context pre_mail or backtest; null if never scored), results_tier (the real-results tier from the same-list pull rank: Top 10%, Upper, Middle, Lower, Bottom 10%; null when no result yet), mail_month, bucket, creative code, publisher and gurus. legacy_score is the retired 1-10 score, only when an old analysis had one. Search by title, publisher, publication, creative code or guru. No sales or revenue.",
    inputSchema: { type: "object", properties: { ...orgArgs, query: { type: "string" }, limit: { type: "integer", minimum: 1, maximum: 100, description: "Default 25." } }, additionalProperties: false },
    effect: "read",
    available: readableFor("promo.read"),
    run: async (ctx, args) => {
      const t = await target(ctx, args, "promo.read");
      const q = str(args, "query", 200) ?? "";
      const all = await brandDirectoryRows(t.organizationId, t.brandId, { platform: ctx.scope === "platform" });
      const rows = filterRows(all, { ...NO_FILTERS, q }).slice(0, limit(args, 25));
      const legacy = await legacyFields(t.organizationId, rows.map((r) => r.id));
      return {
        data: {
          brand: t.brandName,
          matching: filterRows(all, { ...NO_FILTERS, q }).length,
          promos: rows.map((r) => {
            const l = legacy.get(r.id);
            return {
              id: r.id,
              title: r.title,
              publisher: r.publisher,
              gurus: r.gurus,
              publication: r.publication,
              creative_code: r.creativeCode,
              bucket: r.bucket,
              mail_month: mailMonthOf(r),
              ...mailDateJson(r.mailDate),
              predicted: predictedJson(r),
              results_tier: tierLabelOfRank(r.pull?.rank),
              created: r.createdAt.slice(0, 10),
              ...(l?.score != null ? { legacy_score: l.score } : {}),
              ...(l?.star ? { legacy_best_performer: true } : {}),
            };
          }),
          note: "results_tier is how the promo actually sold against other promos mailed to the same lists; predicted is the Promo Model's call. legacy_* fields come from the retired 1-10 review.",
        },
      };
    },
  },
  {
    name: "promo_get",
    title: "Promo Analyzer: one promo",
    description:
      "One promo with Promo Model v1 data: breakdown (big idea, mechanism, offer...), prediction (band, percentile, the copy / product-average / head-to-head parts with details, pre_mail or backtest, late, model version), results from the same-list pull (rank 0-100, tier, lists, measured), the top 8 held copy factors that moved the prediction (helps or hurts), versions and codes. iris_results are the imported IRIS result rows. legacy_review is the retired 1-10 review, only for old analyses that still have a scorecard. Merged duplicates point to the promo they were merged into.",
    inputSchema: { type: "object", properties: { ...orgArgs, promo_id: { type: "string" } }, required: ["promo_id"], additionalProperties: false },
    effect: "read",
    available: readableFor("promo.read"),
    run: async (ctx, args) => {
      const t = await target(ctx, args, "promo.read");
      const promoId = (str(args, "promo_id", 60) ?? "").trim().toLowerCase();
      if (!UUID.test(promoId)) throw new ToolError("promo_id must be a promo id from promo_search.");
      const db = tenantDb(t.organizationId);
      const promo = await db.promo.findFirst({ where: { ...NOT_DRAFT_PROMO, id: promoId, brandId: t.brandId, deletedAt: null, ...(ctx.scope === "platform" ? {} : { AND: [OWNER_VISIBLE] }) }, select: { id: true, title: true, publisher: true, product: true, gurus: true, mergedIntoId: true } });
      if (!promo) throw new ToolError("No promo with that id in this brand. Use promo_search.");
      if (promo.mergedIntoId) throw new ToolError(`This promo was merged into ${promo.mergedIntoId} (a duplicate). Read that one with promo_get.`);
      const [view, analysis, performance] = await Promise.all([
        loadPromoModelView(t.organizationId, t.brandId, promoId),
        currentAnalysisRow(db, promoId),
        db.promoPerformance.findMany({ where: { brandId: t.brandId, promoId }, orderBy: { startDate: "desc" }, take: 5 }),
      ]);
      if (!view) throw new ToolError("That promo no longer exists.");
      const keys = [...new Set(view.codes.filter((c) => c.kind === "creative").map((c) => normalizeCode(c.code)).filter(Boolean))];
      const pulls = await loadCurrentPulls(keys);
      const pull = keys.map((k) => pullFor(pulls, k, view.bucket)).find(Boolean) ?? null;
      const digest = analysis ? analysisDigest(analysis.result, t.brandName) : null;
      const hasScorecard = Boolean(digest && (digest.final != null || digest.scores.length > 0));
      return {
        data: {
          id: promo.id,
          title: promo.title,
          ...registryJson(view.registry, { publisher: promo.publisher, product: promo.product, gurus: promo.gurus }),
          headline: view.headline.headline,
          bucket: view.bucket,
          bucket_source: view.typeSource ?? null,
          ...(view.ungraded ? { not_graded: view.ungraded.reason, publication_type: view.ungraded.label } : {}),
          creative_code: view.creativeCode,
          mail_month: view.mailDate?.value.slice(0, 7) ?? view.mailMonth ?? null,
          ...mailDateJson(view.mailDate),
          codes: view.codes,
          breakdown: view.breakdown,
          prediction: view.prediction ? predictionJson(view.prediction) : null,
          results: pullJson(pull),
          copy_factors: movingFactors(view.factors, 8),
          versions: view.versions.map((v) => ({ id: v.id, label: v.label, status: v.status, primary: v.isPrimary, mail_month: v.mailMonth, band: v.predictionBand })),
          iris_results: performance.map((r) => ({ code: r.promoCode, type: r.sheetType, start: day(r.startDate), end: day(r.endDate), sent: r.sent, clicks: r.clicks, orders: r.orders, revenue: r.revenue, percentile: r.percentile, tier: tierLabel(r.tier) })),
          ...(hasScorecard && digest ? { legacy_review: { retired: true, note: LEGACY_NOTE, score: digest.final, ...digest } } : {}),
          note: "Percentiles and pull ranks are 0-100 within the bucket. results come from the same-list pull (how it sold against other promos mailed to the same lists). For all copy factors use promo_model_get.",
        },
      };
    },
  },
  {
    name: "promo_results",
    title: "Promo Analyzer: real-world results",
    description:
      "A brand's real-world promo results, best first. source \"pull\" (default): the same-list results of its promos (promo, creative code, bucket, pull rank 0-100, tier Top 10% … Bottom 10%, lists, measured), merged duplicates left out, no money. source \"iris\": the imported IRIS result rows (sent, clicks, orders, revenue, percentile, tier; filter by type). \"both\": both lists.",
    inputSchema: {
      type: "object",
      properties: {
        ...orgArgs,
        source: { type: "string", enum: ["pull", "iris", "both"], description: "pull (default), iris or both." },
        type: { type: "string", description: "IRIS rows only: sheet type, e.g. front-end or back-end." },
        limit: { type: "integer", minimum: 1, maximum: 100, description: "Default 50 per list." },
      },
      additionalProperties: false,
    },
    effect: "read",
    available: readableFor("promo.read"),
    run: async (ctx, args) => {
      const t = await target(ctx, args, "promo.read");
      const source = oneOf(args, "source", ["pull", "iris", "both"] as const) ?? "pull";
      const n = limit(args, 50);
      const out: Record<string, unknown> = { brand: t.brandName, source };
      if (source !== "iris") {
        const measured = (await brandDirectoryRows(t.organizationId, t.brandId, { platform: ctx.scope === "platform" })).filter((r) => r.pull).sort(byPullRank);
        out.matching = measured.length;
        out.results = measured.slice(0, n).map((r) => ({
          promo_id: r.id,
          promo: r.title,
          code: r.creativeCode,
          bucket: r.pull!.bucket,
          pull_rank: pct100(r.pull!.rank),
          tier: tierLabelOfRank(r.pull!.rank),
          lists: r.pull!.lists,
          measured: r.pull!.measured,
          mail_month: mailMonthOf(r),
          ...mailDateJson(r.mailDate),
        }));
        out.note = "Same-list results: pull rank is how the promo sold against other promos mailed to the same lists (0-100 within its bucket).";
      }
      if (source !== "pull") {
        const rows = await irisResults(t.organizationId, t.brandId, str(args, "type", 60)?.trim().toLowerCase(), ctx.scope === "platform");
        const digests = await latestResults(t.organizationId, [...new Set(rows.flatMap((r) => (r.promoId ? [r.promoId] : [])))]);
        out.iris_matching = rows.length;
        out.iris_results = rows.slice(0, n).map((r) => ({
          code: r.promoCode,
          label: r.label,
          promo_id: r.promoId,
          headline: r.promoId ? (digests.get(r.promoId)?.headline.headline ?? null) : null,
          type: r.sheetType,
          start: day(r.startDate),
          sent: r.sent,
          clicks: r.clicks,
          orders: r.orders,
          revenue: r.revenue,
          percentile: r.percentile,
          tier: r.tierLabel,
        }));
      }
      return { data: out };
    },
  },
  {
    name: "promo_best_performers",
    title: "Promo Analyzer: best performers",
    description:
      "A brand's best promos (merged duplicates left out): first those whose same-list results are Top 10% or Upper, by pull rank (basis \"results\"); then promos with no result yet that the Promo Model predicts High, by percentile (basis \"predicted\"). Each with headline, bucket, tier, prediction and mail month. Promos starred as best performers in the old Analyzer follow as a separate legacy_starred list. Never uses the retired 1-10 score.",
    inputSchema: { type: "object", properties: { ...orgArgs, limit: { type: "integer", minimum: 1, maximum: 50, description: "Default 12." } }, additionalProperties: false },
    effect: "read",
    available: readableFor("promo.read"),
    run: async (ctx, args) => {
      const t = await target(ctx, args, "promo.read");
      const n = Math.min(50, limit(args, 12));
      const rows = await brandDirectoryRows(t.organizationId, t.brandId, { platform: ctx.scope === "platform" });
      const measured = rows.filter((r) => r.tier === "top10" || r.tier === "upper").sort(byPullRank);
      const predicted = rows
        .filter((r) => !r.pull && r.prediction?.band === "high")
        .sort((a, b) => (b.prediction?.percentile ?? 0) - (a.prediction?.percentile ?? 0));
      const picked = [...measured.map((r) => ({ r, basis: "results" as const })), ...predicted.map((r) => ({ r, basis: "predicted" as const }))].slice(0, n);
      const legacy = await legacyFields(t.organizationId, rows.map((r) => r.id));
      const starred = rows.filter((r) => legacy.get(r.id)?.star).slice(0, n);
      const digests = await latestResults(t.organizationId, [...new Set([...picked.map((p) => p.r.id), ...starred.map((r) => r.id)])]);
      return {
        data: {
          brand: t.brandName,
          promos: picked.map(({ r, basis }) => ({
            id: r.id,
            title: r.title,
            headline: digests.get(r.id)?.headline.headline || null,
            publisher: r.publisher,
            bucket: r.bucket,
            basis,
            results_tier: tierLabelOfRank(r.pull?.rank),
            pull_rank: pct100(r.pull?.rank),
            predicted: predictedJson(r),
            mail_month: mailMonthOf(r),
            ...mailDateJson(r.mailDate),
          })),
          legacy_starred: starred.map((r) => ({ id: r.id, title: r.title, headline: digests.get(r.id)?.headline.headline || null, results_tier: tierLabelOfRank(r.pull?.rank) })),
          note: "basis results: measured on the same lists (Top 10% or Upper). basis predicted: no result yet, the Promo Model predicts High. legacy_starred: promos starred as best performers in the old Analyzer (a person's pick, not a measure).",
        },
      };
    },
  },
  {
    name: "promo_lessons",
    title: "Promo Analyzer: lessons",
    description: "The brand's copy lessons from the Promo Analyzer's Lessons page (what works and what to fix, learned from reviews and results), pinned first.",
    inputSchema: { type: "object", properties: { ...orgArgs, limit: { type: "integer", minimum: 1, maximum: 100, description: "Default 30." } }, additionalProperties: false },
    effect: "read",
    available: readableFor("promo.read"),
    run: async (ctx, args) => {
      const t = await target(ctx, args, "promo.read");
      const rows = await tenantDb(t.organizationId).promoLesson.findMany({ where: { brandId: t.brandId, hidden: false }, orderBy: [{ pinned: "desc" }, { evidenceCount: "desc" }], take: limit(args, 30) });
      return { data: { brand: t.brandName, lessons: rows.map((l) => ({ title: l.title, body: l.body, category: l.category, evidence: l.evidenceCount, from_results: l.fromResults, pinned: l.pinned })) } };
    },
  },
];

const groupArg = { group: { type: "string", enum: GROUPS.map((g) => g.key), description: "creative (creative code), pub (item code) or affiliate. Default creative." } };
const salesFilterArgs = {
  from: { type: "string", description: "YYYY-MM-DD (New York). Default: yesterday." },
  to: { type: "string", description: "YYYY-MM-DD (New York). Default: same as from." },
  pub_type: { type: "string", enum: PUB_TYPES.map((p) => p.key), description: "all, front (Front-End), back (Back-End) or product." },
  market: { type: "string", enum: MARKETS.map((m) => m.key), description: "all (default), financial or health: the affiliate's publisher in Publications." },
  ...Object.fromEntries(FILTER_KEYS.map((f) => [f.key, { type: "array", items: { type: "string" }, description: `Only these ${f.label} values.` }])),
};

function salesView(args: Record<string, unknown>) {
  const params: Record<string, string | string[] | undefined> = {
    from: str(args, "from", 10),
    to: str(args, "to", 10),
    ptype: str(args, "pub_type", 20),
    mkt: str(args, "market", 20),
    group: str(args, "group", 20),
    sort: "revenue",
    dir: "desc",
  };
  for (const f of FILTER_KEYS) {
    const v = args[f.key];
    if (Array.isArray(v)) params[f.key] = v.filter((x): x is string => typeof x === "string");
  }
  return parseView(params);
}

const dollars = (cents: number) => Math.round(cents) / 100;

const SALES_TOOLS: Tool[] = [
  {
    name: "sales_report",
    title: "Agora sales report",
    description:
      "Agora sales (Reporting → Sales) for a date range, grouped by creative code, pub (item code) or affiliate, highest revenue first: orders, revenue (dollars) and average order value, with totals. Platform only.",
    inputSchema: { type: "object", properties: { ...salesFilterArgs, ...groupArg, limit: { type: "integer", minimum: 1, maximum: 100, description: "Groups to list (default 25); totals cover every group." } }, additionalProperties: false },
    effect: "read",
    available: (ctx) => ctx.scope === "platform",
    run: async (_ctx, args) => {
      const view = salesView(args);
      const { rows, totals } = await salesReport(view);
      return {
        data: {
          from: view.filters.from,
          to: view.filters.to,
          group: view.group,
          totals: { orders: totals.orders, revenue: dollars(totals.revenueCents), groups: totals.groups, aov: totals.orders ? dollars(totals.revenueCents / totals.orders) : null },
          rows: rows.slice(0, limit(args, 25)).map((r) => ({ key: r.key, pub: r.pub, orders: r.orders, revenue: dollars(r.revenueCents), aov: r.orders ? dollars(r.revenueCents / r.orders) : null })),
        },
      };
    },
  },
  {
    name: "sales_breakdown",
    title: "Agora sales breakdown",
    description: "One row of sales_report broken down: a creative code by IRIS page, vendor and link; a pub by creative code; an affiliate by pub. Same date and filters as sales_report. Platform only.",
    inputSchema: { type: "object", properties: { ...salesFilterArgs, ...groupArg, key: { type: "string", description: "The creative code, item code or affiliate to break down." } }, required: ["key"], additionalProperties: false },
    effect: "read",
    available: (ctx) => ctx.scope === "platform",
    run: async (_ctx, args) => {
      const view = salesView(args);
      const key = str(args, "key", 300)?.trim();
      if (!key) throw new ToolError("key is required.");
      const rows = await salesBreakdown(view.filters, view.group as Group, key);
      return { data: { from: view.filters.from, to: view.filters.to, group: view.group, key, rows: rows.slice(0, 200).map((r) => ({ label: r.label, iris_page: r.irisPage1, vendor: r.vendor, link: r.irisLink, orders: r.orders, revenue: dollars(r.revenueCents) })) } };
    },
  },
];

const MAIL_FILTER_HELP: Record<string, string> = {
  snd: "Sender names (Paradigm Press, Oxford Financial Group…).",
  lst: "List codes from the sheet (WEALTHRE, OXFDED…).",
  pub: "Pub codes of registry publications.",
  ct: "Campaign types (eLetter Issue, Blast, Internal Dedicated, Paid Freebie, Paid Alert, Paid Editorial, Dedicated).",
  lt: "List types (FREE, PAID).",
  off: "Offer codes.",
  own: "Offer owners (publisher names).",
};
const mailArgs = {
  from: { type: "string", description: "YYYY-MM-DD mail date. Default: 7 days before yesterday." },
  to: { type: "string", description: "YYYY-MM-DD mail date. Default: yesterday (New York)." },
  market: { type: "string", enum: MARKETS.map((m) => m.key), description: "all (default), financial or health: the sender's publisher in Publications." },
  group: { type: "string", enum: MAIL_GROUPS.map((g) => g.key), description: "send (default: one row per send), list, pub (publication), sender, offer or day." },
  ...Object.fromEntries(MAIL_FILTERS.map((f) => [f.key, { type: "array", items: { type: "string" }, description: `Only these values. ${MAIL_FILTER_HELP[f.key] ?? ""}`.trim() }])),
};

function mailView(args: Record<string, unknown>) {
  const params: Record<string, string | string[] | undefined> = { from: str(args, "from", 10), to: str(args, "to", 10), mkt: str(args, "market", 20), group: str(args, "group", 20), sort: str(args, "sort", 20) ?? "revenue", dir: str(args, "dir", 4) ?? "desc" };
  for (const f of MAIL_FILTERS) {
    const v = args[f.key];
    if (Array.isArray(v)) params[f.key] = v.filter((x): x is string => typeof x === "string");
  }
  return parseMailView(params);
}

const rate1 = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 10_000) / 100 : null);
const perThousand = (cents: number, mailed: number) => (mailed > 0 ? Math.round((cents / mailed) * 1000) / 100 : null);

const MAILING_TOOLS: Tool[] = [
  {
    name: "mailings_report",
    title: "Agora mailing results",
    description:
      "Agora's results for email sends (Reporting → Mailings) for a mail-date range: mailed, open rate %, click rate % (unique clickers ÷ mailed), revenue (dollars) and revenue per 1,000 mailed, with totals. Group by send (subject, list, sender), list, pub, sender, offer or day; sort by revenue (default), rpm, click, open, mailed or date. Use for subject lines, list and offer performance, and how our sends did. Platform only.",
    inputSchema: { type: "object", properties: { ...mailArgs, sort: { type: "string", enum: [...MAIL_SORTS], description: "revenue (default), rpm (per 1,000 mailed), click, open, mailed, sends, date, or key (the subject or name)." }, dir: { type: "string", enum: ["desc", "asc"], description: "Default desc (highest first)." }, limit: { type: "integer", minimum: 1, maximum: 100, description: "Rows to list (default 25); totals cover every row." } }, additionalProperties: false },
    effect: "read",
    available: (ctx) => ctx.scope === "platform",
    run: async (_ctx, args) => {
      const view = mailView(args);
      const { rows, totals } = await mailingsReport({ ...view, page: 1 });
      return {
        data: {
          from: view.filters.from,
          to: view.filters.to,
          market: view.filters.market,
          group: view.group,
          totals: { sends: totals.sends, mailed: totals.mailed, open_rate: rate1(totals.opens, totals.mailed), click_rate: rate1(totals.clicks, totals.mailed), revenue: dollars(totals.revenueCents), per_1000_mailed: perThousand(totals.revenueCents, totals.mailed), rows: totals.groups },
          rows: rows.slice(0, limit(args, 25)).map((r) => ({
            ...(view.group === "send" ? { send_id: r.key, date: r.date, subject: r.label } : { key: r.key, label: r.label, sends: r.sends }),
            detail: r.detail || undefined,
            mailed: r.mailed,
            open_rate: rate1(r.opens, r.mailed),
            click_rate: rate1(r.clicks, r.mailed),
            revenue: dollars(r.revenueCents),
            per_1000_mailed: perThousand(r.revenueCents, r.mailed),
            seen_in_ispy: r.seen,
          })),
        },
      };
    },
  },
  {
    name: "mailing_send",
    title: "One Agora send",
    description: "One send from mailings_report (by send_id): its numbers, its offers (revenue and owner), the same list's weighted rates over the 30 days before, and the iSpy emails matched to it. Platform only.",
    inputSchema: { type: "object", properties: { send_id: { type: "string", description: "send_id from mailings_report." } }, required: ["send_id"], additionalProperties: false },
    effect: "read",
    available: (ctx) => ctx.scope === "platform",
    run: async (_ctx, args) => {
      const id = str(args, "send_id", 40)?.trim() ?? "";
      if (!UUID.test(id)) throw new ToolError("send_id must be a send id from mailings_report.");
      const send = await loadSend(id, "all");
      if (!send) throw new ToolError("No send with that id.");
      const b = send.benchmark;
      return {
        data: {
          send_id: send.id,
          date: send.mailDate,
          subject: send.subject,
          list: `${send.listCode} ${send.listName}`.trim(),
          publication: send.pubCode ? `${send.pubCode} ${send.pubName}`.trim() : null,
          sender: send.sender,
          market: send.market,
          campaign_type: send.campaignType,
          list_type: send.listType,
          mailed: send.mailed,
          open_rate: rate1(send.opens, send.mailed),
          click_rate: rate1(send.clicks, send.mailed),
          revenue: dollars(send.revenueCents),
          per_1000_mailed: perThousand(send.revenueCents, send.mailed),
          list_last_30_days: b.sends ? { sends: b.sends, open_rate: b.openRate == null ? null : Math.round(b.openRate * 10_000) / 100, click_rate: b.clickRate == null ? null : Math.round(b.clickRate * 10_000) / 100, per_1000_mailed: b.rpmCents == null ? null : Math.round(b.rpmCents) / 100 } : null,
          offers: send.offers.map((o) => ({ offer: o.offerCode, description: o.offerRaw, owner: o.owner, revenue: dollars(o.revenueCents), link_clicks: o.linkClicks })),
          ispy_emails: send.matches.filter((m) => m.status !== "rejected").map((m) => ({ email_id: m.emailId, subject: m.subject, received: m.receivedAt.toISOString(), status: m.status })),
        },
      };
    },
  },
];

/**
 * "Who recommended NVDA?" in one call: every Track Record trade of the ticker (across all tracked
 * publications; for platform callers across every organization), the editors whose bios mention the
 * company or ticker, and, for platform callers, Master Brain notes (promo and email copy) that
 * mention it, labelled as claims. Built so a chat answers in one step instead of reading notes.
 */
const TICKER = /^[A-Z][A-Z0-9.\-]{0,9}$/;

const TICKER_TOOLS: Tool[] = [
  {
    name: "ticker_lookup",
    title: "Who recommended a stock",
    description:
      "Everything about one stock in a single call: (1) Track Record trades of the ticker in every tracked publication (editor, publication, opened/closed dates, entry/exit, return %), with a per-publication summary; (2) editors whose bios, credentials or track-record text mention the company or ticker; (3) platform only: Master Brain notes (promo and email copy) that mention it, as unverified claims. Use this FIRST for any question about who recommended, bought, sold or holds a stock.",
    inputSchema: {
      type: "object",
      properties: {
        symbol: { type: "string", description: "The ticker, e.g. NVDA." },
        company: { type: "string", description: "The company name, e.g. Nvidia (finds bios and copy that name it)." },
        organization: { type: "string", description: "Optional: only this organization (slug or id). Platform callers search every organization by default." },
        status: { type: "string", enum: ["OPEN", "CLOSED"], description: "Only open or only closed trades." },
      },
      required: ["symbol"],
      additionalProperties: false,
    },
    effect: "read",
    available: readableFor("performance.read"),
    run: async (ctx, args) => {
      const symbol = (str(args, "symbol", 12) ?? "").trim().toUpperCase().replace(/^\$/, "");
      if (!TICKER.test(symbol)) throw new ToolError("symbol must be a ticker like NVDA.");
      const company = str(args, "company", 80)?.trim() || null;
      const status = oneOf(args, "status", ["OPEN", "CLOSED"] as const);
      // Which organizations: platform callers every one (or the one named); organization agents their own.
      let orgIds: string[] | null = null;
      let brandIds: string[] | null = null;
      if (ctx.scope === "platform") {
        if (args.organization) orgIds = [(await target(ctx, args, "performance.read")).organizationId];
      } else {
        await target(ctx, { ...args, brand: undefined }, "performance.read");
        orgIds = [ctx.organization.id];
        brandIds = ctx.brands.filter((b) => agentCan(ctx, "performance.read", b.id)).map((b) => b.id);
      }
      const orgWhere = orgIds ? { organizationId: { in: orgIds } } : {};
      const brandWhere = brandIds ? { brandId: { in: brandIds } } : {};
      const words = [symbol, ...(company ? [company] : [])];
      const { trades, services, publications, editors, links, orgs } = await platformTx(async (tx) => {
        const trades = await tx.trackRecordTrade.findMany({
          where: { ...orgWhere, ...brandWhere, OR: [{ symbol: { equals: symbol, mode: "insensitive" } }, { underlying: { equals: symbol, mode: "insensitive" } }], ...(status ? { status } : {}) },
          orderBy: [{ openDate: "asc" }],
          take: 500,
        });
        const services = await tx.trackRecordService.findMany({ where: { id: { in: [...new Set(trades.map((t) => t.serviceId))] } }, select: { id: true, publicationId: true } });
        const publications = await tx.calendarPublication.findMany({ where: { id: { in: services.map((s) => s.publicationId) } }, select: { id: true, code: true, name: true, organizationId: true } });
        const bioText = words.flatMap((w) => ["shortBio", "longBio", "credentials", "trackRecord"].map((field) => ({ [field]: { contains: w, mode: "insensitive" as const } })));
        const editors = await tx.pubEditor.findMany({
          where: { ...orgWhere, ...brandWhere, deletedAt: null, OR: bioText },
          select: { id: true, name: true, title: true, organizationId: true, shortBio: true, longBio: true, credentials: true, trackRecord: true },
          take: 30,
        });
        const links = await tx.pubPublicationEditor.findMany({ where: { publicationId: { in: publications.map((p) => p.id) } }, select: { publicationId: true, role: true, editor: { select: { name: true } } } });
        const orgs = await tx.organization.findMany({ where: { id: { in: [...new Set([...publications.map((p) => p.organizationId), ...editors.map((e) => e.organizationId)])] } }, select: { id: true, name: true } });
        return { trades, services, publications, editors, links, orgs };
      });
      const orgName = new Map(orgs.map((o) => [o.id, o.name]));
      const pubOfService = new Map(services.map((s) => [s.id, publications.find((p) => p.id === s.publicationId)]));
      const editorsOf = (publicationId: string) => links.filter((l) => l.publicationId === publicationId).map((l) => `${l.editor.name}${l.role && l.role !== "lead" ? ` (${l.role})` : ""}`);
      const byPub = new Map<string, typeof trades>();
      for (const t of trades) byPub.set(t.serviceId, [...(byPub.get(t.serviceId) ?? []), t]);
      const trackRecord = [...byPub.entries()].map(([serviceId, rows]) => {
        const pub = pubOfService.get(serviceId);
        return {
          publication: pub ? `${pub.code} · ${pub.name}` : "Unknown publication",
          organization: pub ? (orgName.get(pub.organizationId) ?? null) : null,
          editors: [...new Set([...rows.map((r) => r.editor).filter((e): e is string => !!e), ...(pub ? editorsOf(pub.id) : [])])],
          summary: statsJson(computeStats(rows.map(statInput))),
          open_now: rows.filter((r) => r.status === "OPEN").length,
          trades: rows.slice(-25).map((r) => ({ name: r.name, symbol: r.symbol, side: r.side, asset: r.assetType, status: r.status, opened: day(r.openDate), closed: day(r.closeDate), entry: r.entryPrice, exit: r.exitPrice, return_pct: pct(r.returnPct), editor: r.editor })),
        };
      });
      const snippet = (text: string | null) => {
        if (!text) return null;
        const lower = text.toLowerCase();
        const at = Math.min(...words.map((w) => lower.indexOf(w.toLowerCase())).filter((i) => i >= 0));
        return Number.isFinite(at) ? text.slice(Math.max(0, at - 160), at + 220).replace(/\s+/g, " ").trim() : null;
      };
      const bios = editors.map((e) => ({ editor: e.name, title: e.title, organization: orgName.get(e.organizationId) ?? null, mentions: snippet(e.trackRecord) ?? snippet(e.credentials) ?? snippet(e.longBio) ?? snippet(e.shortBio) }));
      let claims: { title: string; folder: string | null; note_id: string; snippet: string }[] = [];
      if (ctx.scope === "platform") {
        const hits = await searchMainNotes({ query: words.join(" "), mode: "any", limit: 12 });
        claims = hits.map((h) => ({ title: h.title, folder: h.folder, note_id: h.id, snippet: h.snippet.replace(/\s+/g, " ").slice(0, 300) }));
      }
      return {
        data: {
          symbol,
          company,
          track_record: trackRecord,
          track_record_note: trackRecord.length ? "Recorded trades from the publications' Track Record sheets (verified records)." : "No tracked publication has a recorded trade of this ticker.",
          bios,
          claims,
          claims_note: claims.length ? "Notes that mention the stock (promo and email copy, research). These are claims made in copy, not verified records; read a note with read_note only if needed." : undefined,
        },
      };
    },
  },
];

export const INSIGHT_TOOLS: Tool[] = [...TICKER_TOOLS, ...TRACK_RECORD_TOOLS, ...PROMO_TOOLS, ...SALES_TOOLS, ...MAILING_TOOLS];
/** Tools that need the Reporting permission (platform.reporting.view) for console staff. */
export const SALES_TOOL_NAMES = [...SALES_TOOLS, ...MAILING_TOOLS].map((t) => t.name);
