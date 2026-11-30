import { rawPrisma, tenantDb } from "@pubcommand/db";
import { computeStats, statsByPeriod, todayNY, type Stats } from "../../../../../modules/performance/record-stats";
import { TIER_LABELS, type TierKey } from "../../../../../modules/promo-studio/performance";
import { analysisDigest } from "../../../../../modules/promo-studio/stored";
import { CONSOLE_ORG_SLUG } from "@/lib/console-workspace";
import { bestPerformers, latestResults, listPerformance } from "../promos/insights";
import { listPromos, loadPromo } from "../promos/data";
import { FILTER_KEYS, GROUPS, PUB_TYPES, parseView, salesBreakdown, salesReport, type Group } from "../reporting/queries";
import { brandServices, statInput, tradesFor, trackedEntries } from "../trackrecord/record/data";
import { agentCan, pickBrand, type AgentContext } from "./context";
import { ToolError, UUID, date, limit, oneOf, str, type Tool } from "./tool-kit";

/**
 * Read-only "insight" tools over the apps' data: Track Record (publication records), the Promo
 * Analyzer (promos, reviews, results) and, for platform callers only, Agora sales (Reporting).
 * Organization agents read their own organization with their own permissions; platform callers
 * (platform agents, console BrainChat) name an organization.
 */

const orgArgs = {
  organization: { type: "string", description: "Platform only: the organization's slug or id (see list_organizations). Organization agents leave it out." },
  brand: { type: "string", description: "Brand id, slug or name. Default: the first brand." },
};

type Target = { organizationId: string; organizationName: string; brandId: string; brandName: string };

async function target(ctx: AgentContext, args: Record<string, unknown>, permission: string): Promise<Target> {
  if (ctx.scope === "platform") {
    const wanted = (str(args, "organization", 100) ?? "").trim().toLowerCase();
    if (!wanted) throw new ToolError("organization is required (slug or id). Call list_organizations.");
    const org = await rawPrisma().organization.findFirst({ where: { deletedAt: null, NOT: { slug: CONSOLE_ORG_SLUG }, OR: [{ slug: wanted }, ...(UUID.test(wanted) ? [{ id: wanted }] : [])] }, select: { id: true, name: true } });
    if (!org) throw new ToolError(`No organization "${wanted}". Call list_organizations.`);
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
    readOnly: true,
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
    readOnly: true,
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

const PROMO_TOOLS: Tool[] = [
  {
    name: "promo_search",
    title: "Promo Analyzer: find promos",
    description: "A brand's promos in the Promo Analyzer, newest first, with their effectiveness score (1-10) and best-performer star. Search by title, publisher, product, promo code or guru.",
    inputSchema: { type: "object", properties: { ...orgArgs, query: { type: "string" }, limit: { type: "integer", minimum: 1, maximum: 100, description: "Default 25." } }, additionalProperties: false },
    readOnly: true,
    available: readableFor("promo.read"),
    run: async (ctx, args) => {
      const t = await target(ctx, args, "promo.read");
      const rows = await listPromos(t.organizationId, t.brandId, str(args, "query", 200) ?? "");
      return { data: { brand: t.brandName, promos: rows.slice(0, limit(args, 25)).map((p) => ({ id: p.id, title: p.title, score: p.score, best_performer: p.isBestPerformer, publisher: p.publisher, status: p.status, created: day(p.createdAt) })) } };
    },
  },
  {
    name: "promo_get",
    title: "Promo Analyzer: one promo",
    description: "One promo with its current review: headline, big idea, offer, the 8 sub-scores, strengths, fixes, the final score and its real-world results if imported.",
    inputSchema: { type: "object", properties: { ...orgArgs, promo_id: { type: "string" } }, required: ["promo_id"], additionalProperties: false },
    readOnly: true,
    available: readableFor("promo.read"),
    run: async (ctx, args) => {
      const t = await target(ctx, args, "promo.read");
      const promoId = str(args, "promo_id", 60) ?? "";
      const loaded = await loadPromo(t.organizationId, t.brandId, promoId);
      if (!loaded) throw new ToolError("No promo with that id in this brand. Use promo_search.");
      const performance = await tenantDb(t.organizationId).promoPerformance.findMany({ where: { brandId: t.brandId, promoId }, orderBy: { startDate: "desc" }, take: 5 });
      const p = loaded.promo;
      return {
        data: {
          id: p.id,
          title: p.title,
          publisher: p.publisher,
          product: p.product,
          promo_code: p.promoCode,
          gurus: p.gurus,
          score: p.effectivenessScore,
          best_performer: p.isBestPerformer,
          review: loaded.current ? analysisDigest(loaded.current.result, t.brandName) : null,
          results: performance.map((r) => ({ code: r.promoCode, type: r.sheetType, start: day(r.startDate), end: day(r.endDate), sent: r.sent, clicks: r.clicks, orders: r.orders, revenue: r.revenue, percentile: r.percentile, tier: tierLabel(r.tier) })),
        },
      };
    },
  },
  {
    name: "promo_results",
    title: "Promo Analyzer: real-world results",
    description: "Imported real-world promo results for a brand (sent, clicks, orders, revenue, percentile and tier), best first. Filter by type (sheet type).",
    inputSchema: {
      type: "object",
      properties: { ...orgArgs, type: { type: "string", description: "Sheet type, e.g. front-end or back-end." }, limit: { type: "integer", minimum: 1, maximum: 100, description: "Default 50." } },
      additionalProperties: false,
    },
    readOnly: true,
    available: readableFor("promo.read"),
    run: async (ctx, args) => {
      const t = await target(ctx, args, "promo.read");
      const type = str(args, "type", 60)?.trim().toLowerCase();
      const rows = (await listPerformance(t.organizationId, t.brandId)).filter((r) => !type || (r.sheetType ?? "").toLowerCase().includes(type));
      const ids = rows.flatMap((r) => (r.promoId ? [r.promoId] : []));
      const digests = await latestResults(t.organizationId, [...new Set(ids)]);
      return {
        data: {
          brand: t.brandName,
          matching: rows.length,
          results: rows.slice(0, limit(args, 50)).map((r) => ({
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
          })),
        },
      };
    },
  },
  {
    name: "promo_best_performers",
    title: "Promo Analyzer: best performers",
    description: "A brand's best promos: starred best performers first, then promos in the top band of their results, with headline, score and tier.",
    inputSchema: { type: "object", properties: { ...orgArgs, limit: { type: "integer", minimum: 1, maximum: 50, description: "Default 12." } }, additionalProperties: false },
    readOnly: true,
    available: readableFor("promo.read"),
    run: async (ctx, args) => {
      const t = await target(ctx, args, "promo.read");
      return { data: { brand: t.brandName, promos: (await bestPerformers(t.organizationId, t.brandId, limit(args, 12))).map((p) => ({ ...p, tier: tierLabel(p.tier) })) } };
    },
  },
  {
    name: "promo_lessons",
    title: "Promo Analyzer: lessons",
    description: "The brand's copy lessons from the Promo Analyzer's Lessons page (what works and what to fix, learned from reviews and results), pinned first.",
    inputSchema: { type: "object", properties: { ...orgArgs, limit: { type: "integer", minimum: 1, maximum: 100, description: "Default 30." } }, additionalProperties: false },
    readOnly: true,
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
  ...Object.fromEntries(FILTER_KEYS.map((f) => [f.key, { type: "array", items: { type: "string" }, description: `Only these ${f.label} values.` }])),
};

function salesView(args: Record<string, unknown>) {
  const params: Record<string, string | string[] | undefined> = {
    from: str(args, "from", 10),
    to: str(args, "to", 10),
    ptype: str(args, "pub_type", 20),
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
    readOnly: true,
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
    readOnly: true,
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

export const INSIGHT_TOOLS: Tool[] = [...TRACK_RECORD_TOOLS, ...PROMO_TOOLS, ...SALES_TOOLS];
/** Tools that need the Reporting permission (platform.reporting.view) for console staff. */
export const SALES_TOOL_NAMES = SALES_TOOLS.map((t) => t.name);
