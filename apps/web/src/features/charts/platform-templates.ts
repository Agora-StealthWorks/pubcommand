/**
 * App-wide ChartBuilder templates (chart_platform_templates), owned by the platform and edited in
 * Console → ChartBuilder templates. Every organization gets a linked copy in chart_templates
 * (platform_template_id); a console change rewrites every copy, so organizations never edit them.
 * Seeded create-only by slug from the shared code starters (the ones without `orgs`).
 */
import { platformTx, type Prisma } from "@pubcommand/db";
import { normalizeStyle, TEMPLATE_CATEGORIES, type StyleSpec } from "../../../../../modules/charts/spec";
import { STARTER_TEMPLATES } from "../../../../../modules/charts/templates";

export type PlatformTemplate = {
  id: string;
  slug: string | null;
  name: string;
  description: string;
  category: string;
  sortOrder: number;
  style: StyleSpec;
  updatedAt: Date;
  deletedAt: Date | null;
};

/** The code starters every organization gets: they become the first app-wide templates. */
export const SHARED_STARTERS = STARTER_TEMPLATES.filter((starter) => !starter.orgs);

const SEEDED = Symbol.for("pubcommand.charts.platformTemplatesSeeded");
type SeedFlag = { [SEEDED]?: Promise<void> };

/** Create any missing shared starter as an app-wide template, by slug. Never touches an existing or deleted row. */
export function ensurePlatformTemplates(): Promise<void> {
  const flag = globalThis as SeedFlag;
  flag[SEEDED] ??= platformTx(async (tx) => {
    const have = new Set((await tx.chartPlatformTemplate.findMany({ where: { slug: { not: null } }, select: { slug: true } })).map((row) => row.slug));
    for (const starter of SHARED_STARTERS) {
      if (have.has(starter.slug)) continue;
      await tx.chartPlatformTemplate.createMany({
        data: [{ slug: starter.slug, name: starter.name, description: starter.description, category: starter.category, style: starter.style as unknown as Prisma.InputJsonValue, sortOrder: starter.sortOrder }],
        skipDuplicates: true,
      });
    }
  }).catch((error: unknown) => {
    // Try again on the next request.
    delete flag[SEEDED];
    throw error;
  });
  return flag[SEEDED];
}

function toPlatform(row: { id: string; slug: string | null; name: string; description: string; category: string; sortOrder: number; style: unknown; updatedAt: Date; deletedAt: Date | null }): PlatformTemplate {
  return { ...row, style: normalizeStyle(row.style) };
}

/** App-wide templates in their order; deleted ones only when asked. */
export async function listPlatformTemplates(opts: { includeDeleted?: boolean } = {}): Promise<PlatformTemplate[]> {
  await ensurePlatformTemplates();
  const rows = await platformTx((tx) =>
    tx.chartPlatformTemplate.findMany({
      where: opts.includeDeleted ? {} : { deletedAt: null },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    }),
  );
  return rows.map(toPlatform);
}

export async function getPlatformTemplate(id: string): Promise<PlatformTemplate | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const row = await platformTx((tx) => tx.chartPlatformTemplate.findUnique({ where: { id } }));
  return row ? toPlatform(row) : null;
}

export function cleanCategory(value: unknown, fallback = "PROMO"): string {
  return typeof value === "string" && (TEMPLATE_CATEGORIES as readonly string[]).includes(value) ? value : fallback;
}

/** The fields an organization's copy takes from its app-wide template. */
export function copyFields(template: Pick<PlatformTemplate, "name" | "description" | "category" | "sortOrder" | "style">) {
  return {
    name: template.name,
    description: template.description,
    category: template.category,
    sortOrder: template.sortOrder,
    style: template.style as unknown as Prisma.InputJsonValue,
    locked: true,
  };
}

/** Rewrite every organization's copy of an app-wide template. Returns how many changed. */
export async function syncCopies(tx: Prisma.TransactionClient, template: Pick<PlatformTemplate, "id" | "name" | "description" | "category" | "sortOrder" | "style">): Promise<number> {
  const result = await tx.chartTemplate.updateMany({ where: { platformTemplateId: template.id }, data: copyFields(template) });
  return result.count;
}

/** Same look, compared after normalizing (key order and defaults the same). */
export function sameStyle(a: unknown, b: unknown): boolean {
  return JSON.stringify(normalizeStyle(a)) === JSON.stringify(normalizeStyle(b));
}
