import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { rawPrisma, tenantDb } from "@pubcommand/db";

// Outside a request: work scheduled for after the response is dropped (Brain teaching, website refreshes).
vi.mock("next/server", () => ({ after: () => undefined }));

const { savePublicationRecord, formFrom } = await import("./records");
const { PUBLICATION_FIELDS } = await import("../../../../../modules/pubsetup/fields");

/**
 * A Publication Setup save that changes a publication's code moves everything that points at it by code: its issues,
 * its list mappings (calendar_list_mappings.pub_code) and its calendar promos (calendar_promos.product). Rows of
 * another publication or brand are left alone. Creates everything it needs (no seed data).
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const suffix = randomBytes(4).toString("hex");
const S = suffix.toUpperCase().slice(0, 5);
const ids = { plan: "", org: "", brand: "", other: "", user: "", cal: "", issue: "", mapping: "", promo: "", otherMapping: "", otherPromo: "" };
const OLD = `O${S}`;
const NEW = `N${S}`;

describe("a publication code change re-points rows that hold the code", () => {
  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    const db = rawPrisma();
    const plan = await db.plan.create({ data: { key: `cr-${suffix}`, name: "Code repoint test", seatLimit: 5, monthlyPriceCents: 0 } });
    const org = await db.organization.create({ data: { name: `Repoint ${suffix}`, slug: `cr-${suffix}`, planId: plan.id, seatLimit: 5 } });
    const brand = await db.brand.create({ data: { organizationId: org.id, name: "Repoint", slug: `cr-${suffix}`, niche: "finance" } });
    const other = await db.brand.create({ data: { organizationId: org.id, name: "Other", slug: `cr-o-${suffix}`, niche: "finance" } });
    const user = await db.user.create({ data: { email: `cr-${suffix}@example.com`, name: "Repoint staff" } });
    Object.assign(ids, { plan: plan.id, org: org.id, brand: brand.id, other: other.id, user: user.id });
    const t = tenantDb(org.id);
    ids.cal = (await t.calendarPublication.create({ data: { organizationId: org.id, brandId: brand.id, code: OLD, name: `Repoint Letter ${S}`, slug: `repoint-${suffix}` } })).id;
    ids.issue = (await t.calendarIssue.create({ data: { organizationId: org.id, brandId: brand.id, publicationCode: OLD, title: "Issue" } })).id;
    ids.mapping = (await t.calendarListMapping.create({ data: { organizationId: org.id, brandId: brand.id, labelKey: `list ${suffix}`, label: `List ${S}`, pubCode: OLD } })).id;
    ids.promo = (await t.calendarPromo.create({ data: { organizationId: org.id, brandId: brand.id, name: `Promo ${S}`, product: OLD } })).id;
    // The same code in another brand: not this publication.
    ids.otherMapping = (await t.calendarListMapping.create({ data: { organizationId: org.id, brandId: other.id, labelKey: `list ${suffix}`, label: `List ${S}`, pubCode: OLD } })).id;
    ids.otherPromo = (await t.calendarPromo.create({ data: { organizationId: org.id, brandId: other.id, name: `Other promo ${S}`, product: OLD } })).id;
  });

  afterAll(async () => {
    await rawPrisma().organization.deleteMany({ where: { id: ids.org } });
    await rawPrisma().plan.deleteMany({ where: { id: ids.plan } });
    await rawPrisma().user.deleteMany({ where: { id: ids.user } });
  });

  it("moves issues, list mappings and calendar promos of the brand, audited", async () => {
    const t = tenantDb(ids.org);
    const stored = await t.calendarPublication.findUniqueOrThrow({ where: { id: ids.cal } });
    const saved = await savePublicationRecord(
      { organizationId: ids.org, brandId: ids.brand, actorId: ids.user },
      formFrom(PUBLICATION_FIELDS, stored as unknown as Record<string, unknown>, { code: NEW }),
      ids.cal,
    );
    expect(saved.ok).toBe(true);
    expect((await t.calendarPublication.findFirst({ where: { id: ids.cal }, select: { code: true } }))?.code).toBe(NEW);
    expect((await t.calendarIssue.findFirst({ where: { id: ids.issue }, select: { publicationCode: true } }))?.publicationCode).toBe(NEW);
    expect((await t.calendarListMapping.findFirst({ where: { id: ids.mapping }, select: { pubCode: true } }))?.pubCode).toBe(NEW);
    expect((await t.calendarPromo.findFirst({ where: { id: ids.promo }, select: { product: true } }))?.product).toBe(NEW);
    // Another brand's rows with the same code stay.
    expect((await t.calendarListMapping.findFirst({ where: { id: ids.otherMapping }, select: { pubCode: true } }))?.pubCode).toBe(OLD);
    expect((await t.calendarPromo.findFirst({ where: { id: ids.otherPromo }, select: { product: true } }))?.product).toBe(OLD);
    const audit = await t.auditLog.findFirst({ where: { action: "pubsetup.publication.updated", targetId: ids.cal }, select: { targetType: true, metadata: true } });
    expect(audit).toMatchObject({ targetType: "calendar_publication", metadata: { from: OLD, to: NEW, repointed: { issues: 1, listMappings: 1, calendarPromos: 1 } } });
  });
});
