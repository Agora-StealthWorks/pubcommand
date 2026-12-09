import { Prisma, appendOrgAudit, rawPrisma, tenantDb } from "@pubcommand/db";
import { teachBrain } from "@/features/brain/teach";
import { BULK_CONCURRENCY, mapLimit, type BulkRow } from "../../../../../modules/charts/bulk";
import { renderChart, type ChartMeta } from "../../../../../modules/charts/render";
import { applyStyle, normalizeOverlay, normalizeSpec, normalizeStyle, type ChartSpec, type HeadlineOverlay, type StyleSpec } from "../../../../../modules/charts/spec";
import { STARTER_TEMPLATES, defaultSpec, startersFor } from "../../../../../modules/charts/templates";
import { claimPattern, displayText, isOverridden, literalFigures, type SeriesStats } from "../../../../../modules/charts/tokens";
import { generateFileToken } from "../../../../../modules/charts/api-keys";
import { copyFields, listPlatformTemplates, sameStyle } from "./platform-templates";
import { loadSeries, packBars, packCompare, rangeOf, todayIso, unpackBars, unpackCompare, type LoadedSeries } from "./market";

export type Scope = { organizationId: string; brandId: string; brandName: string; actorId: string | null };

// ----------------------------------------------------------------------------- templates

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

/** Starters already checked in this process, per organization (ensure runs on every template list). */
const CHECKED = Symbol.for("pubcommand.charts.startersChecked");
type CheckedFlag = { [CHECKED]?: Map<string, number> };
const RECHECK_MS = 5 * 60_000;

/**
 * Make sure an organization has its templates:
 * 1. a linked copy of every app-wide template (Console → ChartBuilder templates). A starter row seeded before
 *    app-wide templates existed (same slug) becomes the copy, unless the organization edited it: then it is kept
 *    as the organization's own predefined template, "(team version)", and a fresh copy is made;
 * 2. the starters aimed at this organization (code starters with `orgs`), create-only by slug. One that nobody in
 *    the organization edited follows the code's current design (so fixes to an imported OxfordHub look reach it).
 * Never brings back a row the organization deleted.
 */
export async function ensureStarterTemplates(organizationId: string): Promise<void> {
  const flag = globalThis as CheckedFlag;
  const checked = (flag[CHECKED] ??= new Map());
  const last = checked.get(organizationId);
  if (last && Date.now() - last < RECHECK_MS) return;
  const db = tenantDb(organizationId);
  const [org, brands, platform] = await Promise.all([
    rawPrisma().organization.findUnique({ where: { id: organizationId }, select: { name: true, slug: true } }),
    db.brand.findMany({ where: { organizationId }, select: { name: true } }),
    listPlatformTemplates({ includeDeleted: true }),
  ]);
  const own = startersFor({ name: org?.name ?? "", slug: org?.slug ?? "", brands: brands.map((brand) => brand.name) }).filter((starter) => starter.orgs);
  const slugs = [...platform.map((t) => t.slug), ...own.map((t) => t.slug)].filter((slug): slug is string => Boolean(slug));
  const rows = await db.chartTemplate.findMany({
    where: { OR: [{ platformTemplateId: { in: platform.map((t) => t.id) } }, { slug: { in: slugs } }] },
    select: { id: true, slug: true, name: true, description: true, style: true, platformTemplateId: true, deletedAt: true },
  });
  const edited = new Set(
    (
      await db.auditLog.findMany({
        where: { action: "chart.template.updated", targetType: "chart_template", targetId: { in: rows.map((row) => row.id) } },
        select: { targetId: true },
      })
    ).map((row) => row.targetId),
  );

  for (const template of platform) {
    if (rows.some((row) => row.platformTemplateId === template.id)) continue;
    const legacy = template.slug ? rows.find((row) => row.slug === template.slug && !row.platformTemplateId) : undefined;
    try {
      // Hidden stays hidden: a row the organization deleted, or a template the console removed.
      const hiddenAt = legacy?.deletedAt ?? template.deletedAt ?? null;
      const untouched = legacy && (legacy.deletedAt || !edited.has(legacy.id) || (sameStyle(legacy.style, template.style) && legacy.name === template.name && legacy.description === template.description));
      if (legacy && untouched) {
        // An untouched (or deleted) starter becomes the copy.
        await db.chartTemplate.updateMany({ where: { id: legacy.id }, data: { ...copyFields(template), platformTemplateId: template.id, deletedAt: hiddenAt } });
        continue;
      }
      if (legacy) {
        // The organization changed this starter: keep their version as their own predefined template.
        await db.chartTemplate.updateMany({ where: { id: legacy.id }, data: { slug: null, name: `${legacy.name} (team version)`.slice(0, 120) } });
      }
      // A template the console removed is not copied to organizations that never had it.
      if (template.deletedAt && !legacy) continue;
      await db.chartTemplate.create({ data: { organizationId, slug: template.slug, platformTemplateId: template.id, ...copyFields(template), deletedAt: hiddenAt } });
    } catch (error) {
      // A parallel request linked or created it first (unique violation); anything else is logged.
      if (!isUniqueViolation(error)) console.error("[charts] linking an app-wide template failed", template.id, error);
    }
  }

  for (const starter of own) {
    const row = rows.find((candidate) => candidate.slug === starter.slug);
    try {
      if (!row) {
        await db.chartTemplate.create({
          data: {
            organizationId,
            slug: starter.slug,
            name: starter.name,
            description: starter.description,
            category: starter.category,
            style: starter.style as unknown as Prisma.InputJsonValue,
            locked: true,
            sortOrder: starter.sortOrder,
          },
        });
      } else if (!edited.has(row.id) && !sameStyle(row.style, starter.style)) {
        await db.chartTemplate.updateMany({ where: { id: row.id }, data: { style: starter.style as unknown as Prisma.InputJsonValue } });
      }
    } catch (error) {
      if (!isUniqueViolation(error)) console.error("[charts] seeding a starter failed", starter.slug, error);
    }
  }
  checked.set(organizationId, Date.now());
}

/** Forget that an organization's templates were checked (after a console change, so copies appear at once). */
export function recheckStarterTemplates(): void {
  (globalThis as CheckedFlag)[CHECKED]?.clear();
}

/** app = an app-wide template's copy (edited only in the console); org = the organization's predefined template (locked); team = anyone's. */
export type TemplateKind = "app" | "org" | "team";

export type TemplateRow = {
  id: string;
  slug: string | null;
  name: string;
  description: string;
  category: string;
  locked: boolean;
  kind: TemplateKind;
  style: StyleSpec;
  createdById: string | null;
};

export function templateKind(row: { locked: boolean; platformTemplateId: string | null }): TemplateKind {
  return row.platformTemplateId ? "app" : row.locked ? "org" : "team";
}

const KIND_ORDER: Record<TemplateKind, number> = { app: 0, org: 1, team: 2 };

export async function listTemplates(organizationId: string): Promise<TemplateRow[]> {
  await ensureStarterTemplates(organizationId);
  const rows = await tenantDb(organizationId).chartTemplate.findMany({
    where: { deletedAt: null },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
  });
  // App-wide first (in the console's order), then the organization's predefined ones, then the team's. Code
  // starters aimed at this organization follow the order in code (OxfordHub's order for the imported ones).
  const starterOrder = new Map(STARTER_TEMPLATES.map((starter) => [starter.slug, starter.sortOrder]));
  const orderOf = (row: { slug: string | null; sortOrder: number; platformTemplateId: string | null }) =>
    !row.platformTemplateId && row.slug ? (starterOrder.get(row.slug) ?? row.sortOrder) : row.sortOrder;
  const sorted = [...rows].sort(
    (a, b) => KIND_ORDER[templateKind(a)] - KIND_ORDER[templateKind(b)] || orderOf(a) - orderOf(b) || a.createdAt.getTime() - b.createdAt.getTime(),
  );
  return sorted.map((row) => ({
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    category: row.category,
    locked: row.locked,
    kind: templateKind(row),
    style: normalizeStyle(row.style),
    createdById: row.createdById,
  }));
}

export type DeletedTemplate = { id: string; name: string; locked: boolean; createdById: string | null; deletedAt: Date; platformTemplateId: string | null };

/** Deleted templates, newest first, so they can be restored. */
export async function listDeletedTemplates(organizationId: string): Promise<DeletedTemplate[]> {
  return tenantDb(organizationId).chartTemplate.findMany({
    where: { deletedAt: { not: null } },
    orderBy: { deletedAt: "desc" },
    select: { id: true, name: true, locked: true, createdById: true, deletedAt: true, platformTemplateId: true },
  }) as Promise<DeletedTemplate[]>;
}

// ----------------------------------------------------------------------------- charts

export function firstHeadline(spec: ChartSpec): HeadlineOverlay | null {
  return spec.overlays.find((overlay): overlay is HeadlineOverlay => overlay.type === "headline") ?? null;
}

export function metaOf(series: Pick<LoadedSeries, "symbol" | "name" | "source" | "unit">): ChartMeta {
  return { ticker: series.symbol, name: series.name, source: series.source, unit: series.unit };
}

type Built = { spec: ChartSpec; series: LoadedSeries; stats: SeriesStats | null; tokens: Record<string, string>; headline: string; overridden: boolean };

/** Fetch the data again on the server and mark the headline override. Numbers never come from the client. */
export async function buildChart(rawSpec: unknown): Promise<{ ok: true; built: Built } | { ok: false; error: string }> {
  const spec = normalizeSpec(rawSpec, todayIso());
  const loaded = await loadSeries(spec.data);
  if (!loaded.ok) return { ok: false, error: loaded.error };
  for (const overlay of spec.overlays) if (overlay.type === "headline") overlay.overridden = isOverridden(overlay.text);
  const { stats, tokens } = renderChart({ spec, bars: loaded.series.bars, compare: loaded.series.compare, meta: metaOf(loaded.series) });
  const head = firstHeadline(spec);
  return {
    ok: true,
    built: {
      spec,
      series: loaded.series,
      stats,
      tokens,
      headline: head ? displayText(head.text, tokens, stats?.gainPct, spec.lossWord) : "",
      overridden: spec.overlays.some((overlay) => overlay.type === "headline" && overlay.overridden),
    },
  };
}

function ledgerNote(input: { id: string; built: Built; brandName: string; name: string }) {
  const { built } = input;
  const { spec, series, stats, tokens } = built;
  const head = firstHeadline(spec);
  const range = rangeOf(spec.data);
  const lines = [
    `Chart **${input.name || series.symbol}** for ${input.brandName}.`,
    "",
    `- Symbol: ${series.symbol}${series.name && series.name !== series.symbol ? ` (${series.name})` : ""}`,
    `- Period: ${spec.data.period === "CUSTOM" ? `${range.from} to ${range.to}` : spec.data.period} · ${spec.data.interval} bars · ${spec.data.adjust === "total" ? "dividends reinvested" : "split-adjusted prices"}`,
    `- Data: ${series.source}, ${stats ? `${stats.firstDate} to ${stats.lastDate}` : "no bars"} (${series.bars.length} bars stored with the chart)`,
    stats ? `- Computed gain: ${tokens.gain} (rounded down: ${tokens.gainRounded})${tokens.cagr ? ` · CAGR ${tokens.cagr}` : ""}` : "- Computed gain: none",
    stats ? `- Start ${tokens.start} → end ${tokens.end}` : "",
    head ? `- Headline as shown: "${built.headline}"` : "- No headline",
    head ? `- Claim pattern: ${claimPattern(head.text)}` : "",
    `- Headline overridden: ${built.overridden ? `YES, typed figure(s) ${literalFigures(head?.text ?? "").join(", ")} instead of the data` : "no"}`,
    series.compare?.length ? `- Compared with: ${series.compare.map((line, i) => `${line.symbol} ${tokens[`gain${i + 2}`] ?? "n/a"}`).join(", ")} (${spec.data.compareMode === "rebase" ? "rebased to 100" : "% change"})` : "",
    `- Chart: ${spec.chartType}${spec.perfColors !== "off" ? `, performance colors (${spec.perfColors})` : ""}${spec.data.extended ? ", extended hours" : ""}`,
    `- Size: ${spec.size.w}×${spec.size.h} (${spec.size.preset})`,
    "",
    `Source ref: chart:${input.id}`,
  ];
  return lines.filter((line) => line !== "").join("\n");
}

export async function saveChart(
  scope: Scope,
  input: { spec: unknown; chartId?: string | null; projectId?: string | null; name?: string; batchId?: string | null; via?: "ui" | "bulk" | "api" | "agent"; apiKeyId?: string | null; teach?: boolean },
): Promise<{ ok: true; id: string; overridden: boolean; built: Built } | { ok: false; error: string }> {
  const built = await buildChart(input.spec);
  if (!built.ok) return built;
  const db = tenantDb(scope.organizationId);
  const { spec, series, stats, tokens } = built.built;
  let projectId: string | null = null;
  if (input.projectId) {
    const project = await db.chartProject.findFirst({ where: { id: input.projectId, brandId: scope.brandId, deletedAt: null }, select: { id: true } });
    if (!project) return { ok: false, error: "That project no longer exists." };
    projectId = project.id;
  }
  const name = (input.name ?? "").trim().slice(0, 200) || displayText(spec.title, tokens, stats?.gainPct).slice(0, 200) || series.symbol;
  const data = {
    name,
    symbol: series.symbol,
    spec: spec as unknown as Prisma.InputJsonValue,
    bars: packBars(series.bars),
    stats: stats ? (stats as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
    tokens,
    source: series.source,
    seriesName: series.name,
    unit: series.unit,
    warnings: series.warnings,
    headline: built.built.headline.slice(0, 400),
    headlineOverridden: built.built.overridden,
    templateId: spec.templateId,
    compareBars: packCompare(series.compare) ?? Prisma.DbNull,
  };
  let id: string;
  const existing = input.chartId
    ? await db.chart.findFirst({ where: { id: input.chartId, brandId: scope.brandId, deletedAt: null }, select: { id: true, projectId: true } })
    : null;
  if (existing) {
    await db.chart.updateMany({ where: { id: existing.id }, data: { ...data, projectId: input.projectId === undefined ? existing.projectId : projectId } });
    id = existing.id;
  } else {
    const created = await db.chart.create({
      data: {
        organizationId: scope.organizationId,
        brandId: scope.brandId,
        projectId,
        batchId: input.batchId ?? null,
        createdById: scope.actorId,
        createdVia: input.via ?? "ui",
        apiKeyId: input.apiKeyId ?? null,
        fileToken: generateFileToken(),
        ...data,
      },
    });
    id = created.id;
    if (spec.templateId) await db.chartTemplate.updateMany({ where: { id: spec.templateId }, data: { usageCount: { increment: 1 } } });
  }
  await appendOrgAudit(scope.organizationId, {
    actorId: scope.actorId,
    action: existing ? "chart.updated" : "chart.created",
    targetType: "chart",
    targetId: id,
    metadata: input.apiKeyId ? { via: input.via ?? "api", apiKeyId: input.apiKeyId } : undefined,
  });
  if (input.via !== "bulk" && input.teach !== false) {
    await teachBrain({
      organizationId: scope.organizationId,
      brandId: scope.brandId,
      sourceRef: `chart:${id}`,
      title: `Chart: ${name}`.slice(0, 180),
      body: ledgerNote({ id, built: built.built, brandName: scope.brandName, name }),
      folder: "ChartBuilder",
      source: "charts",
      actorId: scope.actorId,
    });
  }
  return { ok: true, id, overridden: built.built.overridden, built: built.built };
}

export type StoredChart = Awaited<ReturnType<typeof loadChart>>;

export async function loadChart(organizationId: string, brandId: string, chartId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(chartId)) return null;
  const row = await tenantDb(organizationId).chart.findFirst({ where: { id: chartId, brandId, deletedAt: null } });
  if (!row) return null;
  return {
    ...row,
    spec: normalizeSpec(row.spec, todayIso()),
    barsList: unpackBars(row.bars),
    compareList: unpackCompare(row.compareBars),
    meta: { ticker: row.symbol, name: row.seriesName, source: row.source, unit: row.unit } satisfies ChartMeta,
    warningsList: Array.isArray(row.warnings) ? (row.warnings as unknown[]).filter((w): w is string => typeof w === "string") : [],
  };
}

/** data: URIs for every image on a spec, for server-side rendering. */
export async function assetDataUris(organizationId: string, specs: ChartSpec[]): Promise<(assetId: string) => string | null> {
  const ids = [...new Set(specs.flatMap((spec) => spec.overlays.flatMap((overlay) => (overlay.type === "image" ? [overlay.assetId] : []))))];
  if (!ids.length) return () => null;
  const rows = await tenantDb(organizationId).chartAsset.findMany({ where: { id: { in: ids } }, select: { id: true, mimeType: true, data: true } });
  const map = new Map(rows.map((row) => [row.id, `data:${row.mimeType};base64,${Buffer.from(row.data).toString("base64")}`]));
  return (assetId) => map.get(assetId) ?? null;
}

// ----------------------------------------------------------------------------- bulk

export type BulkDesign = { templateId: string | null; style: StyleSpec; size: ChartSpec["size"]; kind?: "rows" | "specs"; apiKeyId?: string | null; projectId?: string | null };

export function bulkSpec(row: BulkRow, design: BulkDesign): ChartSpec {
  const base = defaultSpec(todayIso(), design.style, design.templateId);
  const spec = applyStyle({ ...base, size: design.size }, design.style, design.templateId);
  spec.data = { ...spec.data, symbol: row.symbol, period: row.period, from: row.from ?? spec.data.from, to: row.to ?? spec.data.to, interval: row.interval };
  if (row.title) spec.title = row.title;
  if (row.headline) {
    const head = firstHeadline(spec);
    if (head) head.text = row.headline;
    else {
      const added = normalizeOverlay({
        id: "headline",
        type: "headline",
        text: row.headline,
        x: 0.06,
        y: 0.24,
        style: { size: 104, weight: 800, color: "#0b1220", uppercase: true },
        align: "left",
        box: { fill: "#facc15", radius: 18, padX: 40, padY: 26 },
      });
      if (added) spec.overlays.unshift(added);
    }
  }
  return spec;
}

export const STALE_MS = 20 * 60 * 1000;

export async function runBulk(scope: Scope, batchId: string): Promise<void> {
  const db = tenantDb(scope.organizationId);
  try {
    const batch = await db.chartBatch.findFirst({ where: { id: batchId } });
    if (!batch) return;
    const design = batch.design as unknown as BulkDesign;
    design.style = normalizeStyle(design.style);
    // Bot API batches store finished specs (one per row); UI batches store rows + one design.
    const rows: Array<{ line: number; symbol: string; title: string | null; spec: ChartSpec }> =
      design.kind === "specs"
        ? (batch.rows as unknown as unknown[]).map((raw, index) => {
            const spec = normalizeSpec(raw, todayIso());
            return { line: index + 1, symbol: spec.data.symbol, title: null, spec };
          })
        : (batch.rows as unknown as BulkRow[]).map((row) => ({ line: row.line, symbol: row.symbol, title: row.title, spec: bulkSpec(row, design) }));
    const via = design.kind === "specs" ? ("api" as const) : ("bulk" as const);
    await db.chartBatch.updateMany({ where: { id: batchId }, data: { status: "RUNNING" } });
    const errors: string[] = [];
    const results = await mapLimit(rows, BULK_CONCURRENCY, async (row) => {
      const saved = await saveChart(scope, { spec: row.spec, batchId, projectId: design.projectId ?? null, name: row.title ?? undefined, via, apiKeyId: design.apiKeyId ?? null, teach: false }).catch((error: unknown) => ({ ok: false as const, error: String(error) }));
      if (saved.ok) await db.chartBatch.updateMany({ where: { id: batchId }, data: { done: { increment: 1 } } });
      else {
        errors.push(`${via === "api" ? "Row" : "Line"} ${row.line} (${row.symbol}): ${saved.error}`);
        await db.chartBatch.updateMany({ where: { id: batchId }, data: { failed: { increment: 1 }, errors } });
      }
      return saved.ok ? row : null;
    });
    const made = results.filter(Boolean).length;
    await db.chartBatch.updateMany({ where: { id: batchId }, data: { status: made ? "DONE" : "FAILED", errors } });
    await appendOrgAudit(scope.organizationId, { actorId: scope.actorId, action: "chart.bulk.finished", targetType: "chart_batch", targetId: batchId });
    if (made) {
      const charts = await db.chart.findMany({ where: { batchId }, select: { symbol: true, tokens: true, headlineOverridden: true }, orderBy: { createdAt: "asc" } });
      const body = [
        `Bulk run of ${made} chart${made === 1 ? "" : "s"} for ${scope.brandName}.`,
        "",
        ...charts.map((chart) => {
          const tokens = (chart.tokens ?? {}) as Record<string, string>;
          return `- ${chart.symbol}: ${tokens.gain ?? "n/a"}${tokens.cagr ? ` (CAGR ${tokens.cagr})` : ""}${chart.headlineOverridden ? " · headline overridden" : ""}`;
        }),
        errors.length ? `\nFailed: ${errors.length}` : "",
        "",
        `Source ref: chart-batch:${batchId}`,
      ].join("\n");
      await teachBrain({ organizationId: scope.organizationId, brandId: scope.brandId, sourceRef: `chart-batch:${batchId}`, title: `Chart bulk run (${made} charts)`, body, folder: "ChartBuilder", source: "charts", actorId: scope.actorId });
    }
  } catch (error) {
    console.error("[charts] bulk failed", batchId, error);
    await db.chartBatch.updateMany({ where: { id: batchId }, data: { status: "FAILED", errors: [String(error)] } }).catch(() => undefined);
  }
}
