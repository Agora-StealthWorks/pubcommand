import { buildSiteUrl } from "@pubcommand/core";
import { rawPrisma, tenantDb } from "@pubcommand/db";
import { generateFileToken } from "../../../../../modules/charts/api-keys";
import { botSpec, patchSpec } from "../../../../../modules/charts/bot";
import { CHART_PERIODS, CHART_TYPES, COMPARE_MODES, FONT_FAMILIES, INTERVALS, MAX_COMPARE, PERF_COLORS, SIZE_PRESETS, normalizeSpec, type ChartSpec } from "../../../../../modules/charts/spec";
import { TOKEN_HELP } from "../../../../../modules/charts/tokens";
import { rootDomain } from "@/lib/auth";
import { CONSOLE_ORG_SLUG } from "@/lib/console-workspace";
import { CHART_JSON_SELECT, chartJson, findTemplate } from "../charts/api";
import { listProjects } from "../charts/data";
import { todayIso } from "../charts/market";
import { listTemplates, saveChart, type Scope } from "../charts/server";
import { agentCan, pickBrand, type AgentContext } from "./context";
import { ToolError, requireEffect, UUID, limit, str, type Tool } from "./tool-kit";

/**
 * ChartBuilder (the charts app) for AI agents: list, read, make and change stock and data charts, and
 * get their file links. Organization agents work in their own organization's brands with the access a
 * person needs (charts.read or charts.write: everyone who can open ChartBuilder makes and saves charts).
 * Platform agents name the organization and save only at a level that allows changes (Platform Editor or Admin).
 *
 * The browser editor saves through a JSON server action, so the page tools cannot use it. These tools
 * take the bot API's short request (modules/charts/bot.ts: ticker, template, period, headline, …) or a
 * full spec, and save through the app's own saveChart: the server fetches the data again, every figure
 * comes from it, and the audit log and the Brain's chart note are the same as for a person.
 */

type Target = { scope: Scope & { actorId: string }; organizationName: string; slug: string };

async function target(ctx: AgentContext, args: Record<string, unknown>, write: boolean): Promise<Target> {
  if (ctx.scope === "platform") {
    if (write) requireEffect(ctx, "write");
    const wanted = (str(args, "organization", 100) ?? "").trim().toLowerCase();
    if (!wanted) throw new ToolError("organization is required (slug or id).");
    const org = await rawPrisma().organization.findFirst({ where: { deletedAt: null, suspendedAt: null, NOT: { slug: CONSOLE_ORG_SLUG }, OR: [{ slug: wanted }, ...(UUID.test(wanted) ? [{ id: wanted }] : [])] }, select: { id: true, name: true, slug: true } });
    if (!org) throw new ToolError(`No organization "${wanted}". Call list_organizations.`);
    const brands = await tenantDb(org.id).brand.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, slug: true } });
    const b = str(args, "brand", 100)?.trim().toLowerCase();
    const brand = b ? brands.find((x) => x.id === b || x.slug === b || x.name.toLowerCase() === b) : brands[0];
    if (!brand) throw new ToolError(b ? `No brand "${b}" in ${org.name}. Brands: ${brands.map((x) => x.name).join(", ")}.` : `${org.name} has no brands.`);
    return { scope: { organizationId: org.id, brandId: brand.id, brandName: brand.name, actorId: ctx.agent.userId }, organizationName: org.name, slug: org.slug };
  }
  if (args.organization) throw new ToolError("organization is only for platform agents. You work in your own organization.");
  if (!ctx.subject.entitledModuleIds.includes("charts")) throw new ToolError("ChartBuilder is turned off for this organization.");
  const brand = pickBrand(ctx, args.brand);
  if (!brand) throw new ToolError(args.brand ? "No brand by that name you can work in. Call list_brands." : "This organization has no brands yet.");
  if (!usable(ctx, brand.id)) throw new ToolError("You do not have access to ChartBuilder (charts.read). Ask an admin to change your access in AI Agents MCP.");
  return { scope: { organizationId: ctx.organization.id, brandId: brand.id, brandName: brand.name, actorId: ctx.agent.userId }, organizationName: ctx.organization.name, slug: ctx.organization.slug };
}

/** Like chartsAccess: making and saving charts needs charts.read or charts.write. */
function usable(ctx: AgentContext, brandId: string) {
  return agentCan(ctx, "charts.read", brandId) || agentCan(ctx, "charts.write", brandId);
}
const canRead = (ctx: AgentContext) => ctx.scope === "platform" || (ctx.subject.entitledModuleIds.includes("charts") && ctx.brands.some((brand) => usable(ctx, brand.id)));
/** Changes: platform agents by their level (the gate in tools.ts); organization agents who can use Charts. */
const canWrite = (ctx: AgentContext) => (ctx.scope === "platform" ? true : canRead(ctx));

/** A link on the organization's own host: file links answer only there. */
function orgUrl(ctx: AgentContext, slug: string, pathname: string, search?: string): string {
  return buildSiteUrl({ rootDomain: rootDomain(), requestHost: ctx.host, site: { kind: "org", slug }, pathname, search });
}

/** The editor and file links of a chart, as the bot API gives them, on the organization's host. */
function links(ctx: AgentContext, slug: string, id: string, token: string | null) {
  const file = (ext: string, search?: string) => orgUrl(ctx, slug, `/api/v1/charts/files/${token}.${ext}`, search);
  return {
    editorUrl: orgUrl(ctx, slug, "/charts", `chart=${id}`),
    files: token ? { png: file("png"), jpg: file("jpg"), svg: file("svg"), svgFonts: file("svg", "fonts=embed"), pdf: file("pdf"), ai: file("ai") } : null,
  };
}

function chartId(args: Record<string, unknown>): string {
  const value = (str(args, "chart_id", 40) ?? "").trim().toLowerCase();
  if (!UUID.test(value)) throw new ToolError("chart_id must be an id from list_charts.");
  return value;
}

async function projectId(t: Target, value: unknown): Promise<string | null | undefined> {
  if (value === undefined) return undefined;
  const wanted = typeof value === "string" ? value.trim() : "";
  if (!wanted) return null;
  const projects = await listProjects(t.scope.organizationId, t.scope.brandId);
  const lower = wanted.toLowerCase();
  const hit = projects.find((p) => p.id === lower) ?? projects.find((p) => p.name.toLowerCase() === lower);
  if (!hit) throw new ToolError(`No project "${wanted}" in ${t.scope.brandName}. Projects: ${projects.map((p) => p.name).join(", ") || "none yet (make one in ChartBuilder → Projects)"}.`);
  return hit.id;
}

/** What a chart looks like, in the short request's terms, so an agent can read it back and change it. */
function config(spec: ChartSpec, templates: { id: string; slug: string | null; name: string }[]) {
  const template = spec.templateId ? templates.find((t) => t.id === spec.templateId) : null;
  const headline = spec.overlays.find((o) => o.type === "headline");
  return {
    ticker: spec.data.symbol,
    csvRows: spec.data.symbol.toUpperCase() === "CSV" ? spec.data.csv.split(/\r?\n/).filter((l) => l.trim()).length : undefined,
    period: spec.data.period,
    from: spec.data.from,
    to: spec.data.to,
    interval: spec.data.interval,
    adjust: spec.data.adjust,
    extendedHours: spec.data.extended,
    compare: spec.data.compare.map((line) => ({ ticker: line.symbol, label: line.label, color: line.color })),
    compareMode: spec.data.compareMode,
    template: template ? (template.slug ?? template.name) : null,
    chartType: spec.chartType,
    perfColors: spec.perfColors,
    size: spec.size,
    title: spec.title,
    subtitle: spec.subtitle,
    footerLeft: spec.footerLeft,
    footerRight: spec.footerRight,
    hideSource: spec.hideSource,
    headline: headline && "text" in headline ? headline.text : null,
    decimals: spec.pctDecimals,
    yRange: spec.theme.startAtZero ? "zero" : "fit",
  };
}

async function chartOut(ctx: AgentContext, t: Target, id: string, includeSpec = false, mintFileLink = false) {
  const db = tenantDb(t.scope.organizationId);
  // Charts saved before file links existed get a token when an agent saves them (reads change nothing;
  // they show files: null until then).
  if (mintFileLink) await db.chart.updateMany({ where: { id, brandId: t.scope.brandId, deletedAt: null, fileToken: null }, data: { fileToken: generateFileToken() } });
  const row = await db.chart.findFirst({ where: { id, brandId: t.scope.brandId, deletedAt: null }, select: { ...CHART_JSON_SELECT, spec: true, updatedAt: true } });
  if (!row) throw new ToolError(`No chart ${id} in ${t.scope.brandName}. Call list_charts.`);
  const spec = normalizeSpec(row.spec, todayIso());
  const templates = await listTemplates(t.scope.organizationId);
  return {
    ...chartJson("", row),
    ...links(ctx, t.slug, row.id, row.fileToken),
    updatedAt: row.updatedAt.toISOString(),
    config: config(spec, templates),
    ...(includeSpec ? { spec } : {}),
    note: "files are links anyone with them can open (PNG, JPG, SVG, PDF, AI; add ?scale=1-4 or ?download=1). editorUrl opens the chart in ChartBuilder.",
  };
}

const where = {
  organization: { type: "string", description: "Platform agents only: the organization (slug or id)." },
  brand: { type: "string", description: "Brand id, slug or name (default: the first brand)." },
};

const chartFields = {
  ticker: { type: "string", description: "Symbol: a stock or ETF (AMD), crypto (BTC-USD), a ratio (CPER/GLD), a FRED series (FRED:DGS10), or CSV with csv." },
  csv: { type: "string", description: "With ticker CSV: pasted data, a header row then date,value (or date,open,high,low,close) rows." },
  template: { type: "string", description: "A template's slug, id or name (chart_options). New charts default to the first Promo template; on a change it restyles the chart and keeps its data, title and headline." },
  period: { type: "string", enum: CHART_PERIODS.filter((p) => p !== "CUSTOM"), description: "Time span (default 5Y). Or send from/to." },
  from: { type: "string", description: "Start day YYYY-MM-DD (a custom range)." },
  to: { type: "string", description: "End day YYYY-MM-DD (default today)." },
  interval: { type: "string", enum: [...INTERVALS], description: "Bar size. Default: picked from the span (daily up to 2 years, weekly up to 8, monthly beyond)." },
  adjust: { type: "string", enum: ["split", "total"], description: "split: price only (default). total: dividends reinvested." },
  extendedHours: { type: "boolean", description: "Off by default. Intraday: include pre-market and after-hours. Daily charts ending today: end on the latest pre-market or after-hours price." },
  compare: { type: "array", items: { type: "string" }, description: `Up to ${MAX_COMPARE} more tickers drawn on the same axis.` },
  compareMode: { type: "string", enum: [...COMPARE_MODES], description: "pct: % change from the first bar. rebase: every line starts at 100." },
  chartType: { type: "string", enum: [...CHART_TYPES] },
  perfColors: { type: "string", enum: [...PERF_COLORS], description: "Color the line by performance: off, overall (by the total move) or segments (each step)." },
  size: { type: "string", enum: Object.keys(SIZE_PRESETS), description: "Canvas size preset (chart_options lists the pixel sizes)." },
  title: { type: "string", description: "May use tokens such as {name} and {ticker}." },
  subtitle: { type: "string" },
  footerLeft: { type: "string" },
  footerRight: { type: "string" },
  hideSource: { type: "boolean", description: "true leaves the data source (\"Source: …\") off the footer; other footer text stays." },
  headline: { type: "string", description: "The big headline. Write figures as tokens ({gain}, {gainRounded}, {cagr}, {span}…), never typed numbers: a typed figure is flagged as an override. \\n makes a new line." },
  decimals: { type: "integer", minimum: 0, maximum: 2, description: "Decimals in % figures." },
  yRange: { type: "string", enum: ["fit", "zero"], description: "fit: the axis fits the data. zero: the axis starts at 0." },
  name: { type: "string", description: "The chart's name in ChartBuilder (default: the title as shown, or the ticker)." },
  project: { type: "string", description: "A project's id or name to file the chart in (\"\" takes it out of its project)." },
};

const SHORT_KEYS = ["ticker", "csv", "period", "from", "to", "interval", "adjust", "extendedHours", "compare", "compareMode", "chartType", "perfColors", "size", "title", "subtitle", "footerLeft", "footerRight", "hideSource", "headline", "decimals", "yRange"] as const;

function shortRequest(args: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(SHORT_KEYS.filter((key) => args[key] !== undefined).map((key) => [key, args[key]]));
}

async function templateFor(t: Target, wanted: unknown) {
  const templates = await listTemplates(t.scope.organizationId);
  const template = findTemplate(templates, wanted);
  if (template === undefined) throw new ToolError(`No template "${String(wanted)}". chart_options lists them.`);
  return template;
}

export const CHART_TOOLS: Tool[] = [
  {
    name: "chart_options",
    title: "ChartBuilder options",
    description:
      "Everything create_chart and update_chart accept: periods, intervals, sizes (pixels), chart types, performance colors, compare modes, headline tokens, the organization's templates and the brand's projects, plus the rules for figures.",
    inputSchema: { type: "object", properties: { ...where }, additionalProperties: false },
    effect: "read",
    available: canRead,
    run: async (ctx, args) => {
      const t = await target(ctx, args, false);
      const [templates, projects] = await Promise.all([listTemplates(t.scope.organizationId), listProjects(t.scope.organizationId, t.scope.brandId)]);
      return {
        data: {
          brand: `${t.organizationName} · ${t.scope.brandName}`,
          periods: CHART_PERIODS.filter((p) => p !== "CUSTOM"),
          intervals: INTERVALS,
          adjust: ["split", "total"],
          sizes: Object.fromEntries(Object.entries(SIZE_PRESETS).map(([key, s]) => [key, `${s.w}×${s.h} (${s.label})`])),
          chartTypes: CHART_TYPES,
          perfColors: PERF_COLORS,
          compareModes: COMPARE_MODES,
          maxCompareLines: MAX_COMPARE,
          fonts: FONT_FAMILIES,
          designFields:
            "A full spec (include_spec) can set every design option: theme.bgKind/background2/pattern/header/border, text styles (font, weight, italic, glow), theme.line (smooth, glow, dashed, gradient), theme.area (color2, opacity2), theme.grid (vertical, frame), theme.yAxis (prefix, suffix, min, max, ticks, decimals, title, line, growth), theme.xAxis (dates, format, density, title, style), theme.paddingSides, and band overlays.",
          yRange: ["fit", "zero"],
          decimals: [0, 1, 2],
          tokens: { ...TOKEN_HELP, "gain2…gain5": "Total change of compare lines 1-4", "name2…name5": "Compare line names" },
          templates: templates.map((tpl) => ({ slug: tpl.slug, id: tpl.id, name: tpl.name, category: tpl.category, description: tpl.description })),
          projects: projects.map((p) => ({ id: p.id, name: p.name, charts: p.chartCount })),
          rules: [
            "Numbers come from the data: write {gain} or {gainRounded} in a headline, never a typed figure (it is saved but flagged as overridden).",
            "Read a chart's warnings and pass them on.",
            "Styling beyond these fields (colors, fonts, arrows, callouts, images) comes from the template; pick a template, or send a full spec from get_chart (include_spec) with changes.",
          ],
        },
      };
    },
  },
  {
    name: "list_charts",
    title: "List charts",
    description: "A brand's saved charts, newest change first: name, ticker, headline as shown, figures and project.",
    inputSchema: {
      type: "object",
      properties: { ...where, project: { type: "string", description: "Only this project (id or name)." }, search: { type: "string", description: "Words in the name or ticker." }, limit: { type: "integer", minimum: 1, maximum: 100 } },
      additionalProperties: false,
    },
    effect: "read",
    available: canRead,
    run: async (ctx, args) => {
      const t = await target(ctx, args, false);
      const project = await projectId(t, args.project);
      const search = str(args, "search", 80)?.trim();
      const rows = await tenantDb(t.scope.organizationId).chart.findMany({
        where: {
          brandId: t.scope.brandId,
          deletedAt: null,
          ...(project ? { projectId: project } : {}),
          ...(search ? { OR: [{ name: { contains: search, mode: "insensitive" as const } }, { symbol: { contains: search, mode: "insensitive" as const } }] } : {}),
        },
        orderBy: { updatedAt: "desc" },
        take: limit(args, 30),
        select: { id: true, name: true, symbol: true, headline: true, headlineOverridden: true, tokens: true, projectId: true, updatedAt: true, createdVia: true },
      });
      return {
        data: {
          brand: `${t.organizationName} · ${t.scope.brandName}`,
          charts: rows.map((r) => {
            const tokens = (r.tokens && typeof r.tokens === "object" ? r.tokens : {}) as Record<string, string>;
            return { id: r.id, name: r.name, ticker: r.symbol, headline: r.headline, headlineOverridden: r.headlineOverridden, gain: tokens.gain ?? null, span: tokens.span ?? null, projectId: r.projectId, madeVia: r.createdVia, updatedAt: r.updatedAt.toISOString() };
          }),
        },
      };
    },
  },
  {
    name: "get_chart",
    title: "Get a chart",
    description: "One chart: its settings (ticker, period, template, type, size, title, headline…), the figures the data produced, warnings, the editor link and file links (PNG, JPG, SVG, PDF). include_spec adds the full chart spec.",
    inputSchema: { type: "object", properties: { ...where, chart_id: { type: "string" }, include_spec: { type: "boolean" } }, required: ["chart_id"], additionalProperties: false },
    effect: "read",
    available: canRead,
    run: async (ctx, args) => {
      const t = await target(ctx, args, false);
      const id = chartId(args);
      return { data: await chartOut(ctx, t, id, args.include_spec === true), targetType: "chart", targetId: id };
    },
  },
  {
    name: "create_chart",
    title: "Make a chart",
    description:
      "Make and save a chart in ChartBuilder from a ticker and a template plus optional fields (see chart_options), or from a full spec. PubCommand fetches the market data, computes every figure and returns them with the file links.",
    inputSchema: { type: "object", properties: { ...where, ...chartFields, spec: { type: "object", description: "Instead of the fields: a full chart spec (from get_chart include_spec)." } }, additionalProperties: false },
    effect: "write",
    available: canWrite,
    run: async (ctx, args) => {
      const t = await target(ctx, args, true);
      const body = args.spec !== undefined ? { spec: args.spec } : shortRequest(args);
      const template = args.spec === undefined ? await templateFor(t, args.template) : null;
      const built = botSpec(body, template?.style ?? null, template?.id ?? null, todayIso());
      if (!built.ok) throw new ToolError(built.error);
      const saved = await saveChart(t.scope, { spec: built.spec, projectId: (await projectId(t, args.project)) ?? null, name: str(args, "name", 200), via: "agent" });
      if (!saved.ok) throw new ToolError(saved.error);
      return { data: { message: "Chart saved.", chart: await chartOut(ctx, t, saved.id, false, true) }, targetType: "chart", targetId: saved.id };
    },
  },
  {
    name: "update_chart",
    title: "Change a chart",
    description:
      "Change a saved chart: send only the fields to change (the rest keep their values), a template to restyle it, or a full spec. The data is fetched again and every figure recomputed.",
    inputSchema: { type: "object", properties: { ...where, chart_id: { type: "string" }, ...chartFields, spec: { type: "object", description: "Instead of the fields: the whole new chart spec." } }, required: ["chart_id"], additionalProperties: false },
    effect: "write",
    available: canWrite,
    run: async (ctx, args) => {
      const t = await target(ctx, args, true);
      const id = chartId(args);
      const row = await tenantDb(t.scope.organizationId).chart.findFirst({ where: { id, brandId: t.scope.brandId, deletedAt: null }, select: { id: true, name: true, spec: true } });
      if (!row) throw new ToolError(`No chart ${id} in ${t.scope.brandName}. Call list_charts.`);
      const today = todayIso();
      let spec: ChartSpec;
      if (args.spec !== undefined) spec = normalizeSpec(args.spec, today);
      else {
        const template = args.template !== undefined ? await templateFor(t, args.template) : null;
        const patched = patchSpec(normalizeSpec(row.spec, today), shortRequest(args), template?.style ?? null, template?.id ?? null, today);
        if (!patched.ok) throw new ToolError(patched.error);
        spec = patched.spec;
      }
      const saved = await saveChart(t.scope, { spec, chartId: row.id, projectId: await projectId(t, args.project), name: str(args, "name", 200) ?? row.name, via: "agent" });
      if (!saved.ok) throw new ToolError(saved.error);
      return { data: { message: "Chart saved.", chart: await chartOut(ctx, t, saved.id, false, true) }, targetType: "chart", targetId: saved.id };
    },
  },
];
