import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformTx, rawPrisma, tenantDb } from "@pubcommand/db";
import { clearRegistryCache } from "../promo-model/registry-links";
import { linkEditorToGuru, pushRegistryToSetup, pushSetupToRegistry, reconcilePublicationSetup } from "./setup-sync";

/**
 * Publication Setup ↔ the Publications registry against the local database: a registry save updates the linked
 * record's name and code (and re-points its issues), a Publication Setup save updates the registry (keeping the old
 * name as an alias), clashing codes are left alone with a warning, the reconcile job only fills what is missing and is
 * idempotent, and editors link to the registry guru they name (never a namesake at another publisher). Creates
 * everything it needs (no seed data).
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const suffix = randomBytes(4).toString("hex");
const S = suffix.toUpperCase();
const ids = { org: "", plan: "", brand: "", publisher: "", other: "", calA: "", calB: "", calC: "", pubA: "", pubC: "", pubX: "", guru: "", namesake: "", editor: "", stranger: "", issue: "" };
const code = (letter: string) => `${letter}${S.slice(0, 6)}`;

describe("publication setup ↔ registry sync", () => {
  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    const db = rawPrisma();
    const plan = await db.plan.create({ data: { key: `ss-${suffix}`, name: "Setup sync test", seatLimit: 5, monthlyPriceCents: 0 } });
    const org = await db.organization.create({ data: { name: `SS ${suffix}`, slug: `ss-${suffix}`, planId: plan.id, seatLimit: 5 } });
    const brand = await db.brand.create({ data: { organizationId: org.id, name: "Sync Trader", slug: `ss-${suffix}`, niche: "finance" } });
    Object.assign(ids, { org: org.id, plan: plan.id, brand: brand.id });
    const t = tenantDb(org.id);
    const cal = (c: string, name: string) => t.calendarPublication.create({ data: { organizationId: org.id, brandId: brand.id, code: c, name, slug: c.toLowerCase() } });
    ids.calA = (await cal(code("A"), `Alpha Letter ${S}`)).id;
    ids.calB = (await cal(code("B"), `Beta Letter ${S}`)).id;
    ids.calC = (await cal(code("C"), `Gamma Calendar Name ${S}`)).id;
    ids.issue = (await t.calendarIssue.create({ data: { organizationId: org.id, brandId: brand.id, publicationCode: code("A"), title: "Issue one" } })).id;
    await platformTx(async (tx) => {
      ids.publisher = (await tx.ispyPublisher.create({ data: { name: `Sync House ${S}`, type: "INTERNAL", linkedOrganizationId: org.id } })).id;
      ids.other = (await tx.ispyPublisher.create({ data: { name: `Rival House ${S}`, type: "COMPETITOR" } })).id;
      const link = { publisherId: ids.publisher, linkedOrganizationId: org.id, linkedBrandId: brand.id };
      ids.pubA = (await tx.ispyPublication.create({ data: { ...link, name: `Alpha Letter ${S}`, code: code("A"), funnel: "front_end", linkedCalendarPublicationId: ids.calA } })).id;
      // A registry publication with no code and a different name (the reconcile case).
      ids.pubC = (await tx.ispyPublication.create({ data: { ...link, name: `Gamma Registry Name ${S}`, linkedCalendarPublicationId: ids.calC } })).id;
      // An unlinked publication of the same publisher holding code X (registry clash).
      ids.pubX = (await tx.ispyPublication.create({ data: { publisherId: ids.publisher, name: `Unlinked ${S}`, code: code("X") } })).id;
      ids.guru = (await tx.ispyGuru.create({ data: { name: `Jane Sync ${S}`, publisherId: ids.publisher } })).id;
      ids.namesake = (await tx.ispyGuru.create({ data: { name: `Bob Rival ${S}`, publisherId: ids.other } })).id;
    });
    ids.editor = (await t.pubEditor.create({ data: { organizationId: org.id, brandId: brand.id, name: `jane sync ${S}`, slug: `jane-${suffix}` } })).id;
    ids.stranger = (await t.pubEditor.create({ data: { organizationId: org.id, brandId: brand.id, name: `Bob Rival ${S}`, slug: `bob-${suffix}` } })).id;
    await t.pubPublicationEditor.create({ data: { organizationId: org.id, publicationId: ids.calA, editorId: ids.editor, role: "co-editor" } });
    clearRegistryCache();
  });

  afterAll(async () => {
    await rawPrisma().organization.deleteMany({ where: { id: ids.org } });
    await rawPrisma().plan.deleteMany({ where: { id: ids.plan } });
    await platformTx(async (tx) => {
      await tx.ispyGuru.deleteMany({ where: { id: { in: [ids.guru, ids.namesake] } } });
      await tx.ispyPublisher.deleteMany({ where: { id: { in: [ids.publisher, ids.other] } } });
    });
    clearRegistryCache();
  });

  const calendar = async (id: string) => (await tenantDb(ids.org).calendarPublication.findFirst({ where: { id }, select: { name: true, code: true, tier: true, pubType: true } }))!;
  const registry = (id: string) => platformTx((tx) => tx.ispyPublication.findUniqueOrThrow({ where: { id }, select: { name: true, code: true, aliases: true } }));

  it("a registry save updates the record's name and code, re-points its issues and fills an empty tier", async () => {
    await platformTx((tx) => tx.ispyPublication.update({ where: { id: ids.pubA }, data: { name: `Alpha Renamed ${S}`, code: code("N") } }));
    const r = await pushRegistryToSetup(ids.pubA, null);
    expect(r?.warnings).toEqual([]);
    expect(await calendar(ids.calA)).toMatchObject({ name: `Alpha Renamed ${S}`, code: code("N"), tier: "Front-end", pubType: null });
    const issue = await tenantDb(ids.org).calendarIssue.findFirst({ where: { id: ids.issue }, select: { publicationCode: true } });
    expect(issue?.publicationCode).toBe(code("N"));
    const audit = await tenantDb(ids.org).auditLog.findFirst({ where: { action: "pubsetup.publication.registry_synced", targetId: ids.calA }, select: { targetType: true } });
    expect(audit?.targetType).toBe("calendar_publication");
  });

  it("a registry code another record of the brand uses is left alone, with a warning", async () => {
    await platformTx((tx) => tx.ispyPublication.update({ where: { id: ids.pubA }, data: { code: code("B") } }));
    const r = await pushRegistryToSetup(ids.pubA, null);
    expect(r?.warnings.join(" ")).toContain(`Code ${code("B")} is already used by Beta Letter ${S}`);
    expect((await calendar(ids.calA)).code).toBe(code("N"));
    await platformTx((tx) => tx.ispyPublication.update({ where: { id: ids.pubA }, data: { code: code("N") } }));
  });

  it("a Publication Setup save updates the registry and keeps the old name as an alias", async () => {
    await tenantDb(ids.org).calendarPublication.updateMany({ where: { id: ids.calA }, data: { name: `Alpha Setup ${S}`, code: code("S") } });
    const r = await pushSetupToRegistry(ids.calA, null);
    expect(r?.warnings).toEqual([]);
    const pub = await registry(ids.pubA);
    expect(pub).toMatchObject({ name: `Alpha Setup ${S}`, code: code("S") });
    expect(pub.aliases).toContain(`Alpha Renamed ${S}`);
  });

  it("a Publication Setup code another registry publication of the publisher has is left alone there", async () => {
    await tenantDb(ids.org).calendarPublication.updateMany({ where: { id: ids.calA }, data: { code: code("X") } });
    const r = await pushSetupToRegistry(ids.calA, null);
    expect(r?.warnings.join(" ")).toContain(`already has the pub code ${code("X")}`);
    expect((await registry(ids.pubA)).code).toBe(code("S"));
    await tenantDb(ids.org).calendarPublication.updateMany({ where: { id: ids.calA }, data: { code: code("S") } });
  });

  it("editors link to the registry guru they name and the guru to their publications; namesakes elsewhere are not linked", async () => {
    clearRegistryCache();
    const r = await linkEditorToGuru(ids.editor, null);
    expect(r).toMatchObject({ guruId: ids.guru, linked: true, guruPublicationsAdded: 1 });
    const links = await platformTx((tx) => tx.ispyGuruPublication.findMany({ where: { guruId: ids.guru }, select: { publicationId: true, role: true } }));
    expect(links).toEqual([{ publicationId: ids.pubA, role: "co-editor" }]);
    expect(await linkEditorToGuru(ids.stranger, null)).toMatchObject({ guruId: null, linked: false });
    // Again: nothing new.
    expect(await linkEditorToGuru(ids.editor, null)).toMatchObject({ linked: false, guruPublicationsAdded: 0 });
  });

  it("the reconcile job fills only what is missing, lists name differences and is idempotent", async () => {
    const first = await reconcilePublicationSetup();
    expect((await registry(ids.pubC)).code).toBe(code("C"));
    // Names that differ are never overwritten, in either direction.
    expect((await registry(ids.pubC)).name).toBe(`Gamma Registry Name ${S}`);
    expect((await calendar(ids.calC)).name).toBe(`Gamma Calendar Name ${S}`);
    expect(first.names).toContainEqual({ calendarPublicationId: ids.calC, calendarName: `Gamma Calendar Name ${S}`, registryName: `Gamma Registry Name ${S}` });
    expect(first.registryCodesFilled).toBeGreaterThanOrEqual(1);
    const second = await reconcilePublicationSetup();
    expect(second).toMatchObject({ registryCodesFilled: 0, tiersFilled: 0, issuesRepointed: 0, editorsLinked: 0, guruPublicationsAdded: 0 });
    expect(second.names).toContainEqual({ calendarPublicationId: ids.calC, calendarName: `Gamma Calendar Name ${S}`, registryName: `Gamma Registry Name ${S}` });
    const audit = await platformTx((tx) => tx.platformAuditLog.findFirst({ where: { action: "ispy.publication_setup.reconciled" }, orderBy: { createdAt: "desc" }, select: { targetType: true } }));
    expect(audit?.targetType).toBe("job");
  });
});
