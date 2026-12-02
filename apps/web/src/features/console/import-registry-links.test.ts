import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { platformTx, rawPrisma } from "@pubcommand/db";

/**
 * The console imports (OxfordHub export, brain vault) link their promos to the Publications registry by id and never
 * write the legacy text columns (promos.publisher / product / gurus): text that matches links, text that does not opens
 * a review row (Publications → Unlinked promo fields) and never creates a registry record. Creates its own
 * organization, brand and registry records; the console workspace is this test's organization.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const suffix = randomBytes(4).toString("hex");
const S = suffix.toUpperCase();
const CODE = `V${S.slice(0, 5)}`;
const ids = { plan: "", org: "", brand: "", publisher: "", publication: "", guru: "" };

vi.mock("@/lib/console-workspace", () => ({ ensureConsoleOrganization: async () => ids.org }));

import { importOxfordHub, oxfordhubLinkHints } from "./oxfordhub-import";
import { createVaultPromo } from "./brain-vault-import";
import { clearRegistryCache } from "../promo-model/registry-links";

const read = (id: string) =>
  platformTx((tx) =>
    tx.promo.findUniqueOrThrow({
      where: { id },
      select: { publisher: true, product: true, gurus: true, publisherRefId: true, publicationRefId: true, registryLinkSource: true, guruLinks: { select: { guruId: true } } },
    }),
  );

describe("console imports link promos to the registry", () => {
  let dir = "";

  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    const db = rawPrisma();
    const plan = await db.plan.create({ data: { key: `irl-${suffix}`, name: "Import links test", seatLimit: 5, monthlyPriceCents: 0 } });
    const org = await db.organization.create({ data: { name: `Import House ${S}`, slug: `irl-${suffix}`, planId: plan.id, seatLimit: 5 } });
    const brand = await db.brand.create({ data: { organizationId: org.id, name: `Import Brand ${S}`, slug: `irl-${suffix}`, niche: "finance" } });
    Object.assign(ids, { plan: plan.id, org: org.id, brand: brand.id });
    await platformTx(async (tx) => {
      ids.publisher = (await tx.ispyPublisher.create({ data: { name: `Import House ${S}`, type: "INTERNAL", linkedOrganizationId: org.id } })).id;
      ids.publication = (await tx.ispyPublication.create({ data: { publisherId: ids.publisher, name: `Import Letter ${S}`, code: CODE, funnel: "front_end" } })).id;
      ids.guru = (await tx.ispyGuru.create({ data: { name: `Import Guru ${S}`, publisherId: ids.publisher } })).id;
      await tx.ispyGuruPublication.create({ data: { guruId: ids.guru, publicationId: ids.publication, role: "editor" } });
    });
    clearRegistryCache();
    dir = mkdtempSync(join(tmpdir(), "oxfordhub-"));
  });

  afterAll(async () => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    await rawPrisma().organization.deleteMany({ where: { id: ids.org } });
    await rawPrisma().plan.deleteMany({ where: { id: ids.plan } });
    await platformTx(async (tx) => {
      await tx.ispyGuru.deleteMany({ where: { id: ids.guru } });
      await tx.ispyPublisher.deleteMany({ where: { id: ids.publisher } });
    });
    clearRegistryCache();
  });

  it("OxfordHub: the old review's publisher, product and gurus become links, never text", async () => {
    expect(oxfordhubLinkHints({ publisher: "P", product: null, gurus: [" G ", ""] })).toEqual({ publisher: "P", product: null, experts: ["G"] });
    const reviews = [
      { id: `ok-${suffix}`, filename: `Matched ${S}.txt`, publisher: `the import house ${S}`, product: `import letter ${S}`, gurus: [`Import Guru ${S}`], inputType: "text" },
      { id: `miss-${suffix}`, filename: `Unmatched ${S}.txt`, publisher: `Nobody House ${S}`, product: `Mystery Letter ${S}`, gurus: [`Mystery Guru ${S}`], inputType: "text" },
    ];
    writeFileSync(join(dir, "reviews.json"), JSON.stringify(reviews));
    const result = await importOxfordHub({ dir, apply: true });
    expect(result.applied).toBe(true);
    const made = await platformTx((tx) => tx.promo.findMany({ where: { organizationId: ids.org, source: { in: reviews.map((r) => `oxfordhub:${r.id}`) } }, select: { id: true, source: true } }));
    expect(made).toHaveLength(2);
    const byId = new Map(made.map((p) => [p.source!.slice("oxfordhub:".length), p.id]));

    const ok = await read(byId.get(`ok-${suffix}`)!);
    expect(ok).toMatchObject({ publisher: null, product: null, gurus: [], publisherRefId: ids.publisher, publicationRefId: ids.publication, registryLinkSource: "auto" });
    expect(ok.guruLinks.map((g) => g.guruId)).toEqual([ids.guru]);

    const missId = byId.get(`miss-${suffix}`)!;
    expect(await read(missId)).toMatchObject({ publisher: null, product: null, gurus: [], publisherRefId: null, publicationRefId: null, guruLinks: [] });
    const reviewsOpen = await platformTx((tx) => tx.registryLinkReview.findMany({ where: { promoId: missId, status: "open" }, select: { entityType: true, rawText: true } }));
    expect(reviewsOpen.map((r) => r.entityType).sort()).toEqual(["guru", "publication", "publisher"]);
    expect(await platformTx((tx) => tx.ispyPublisher.count({ where: { name: `Nobody House ${S}` } }))).toBe(0);

    // Audited per promo.
    const audits = await platformTx((tx) => tx.auditLog.findMany({ where: { organizationId: ids.org, action: "promo.created", targetId: { in: made.map((p) => p.id) } } }));
    expect(audits.map((a) => a.targetType)).toEqual(["promo", "promo"]);
  });

  it("brain vault: the organization and the folder's pub code become links, never text", async () => {
    const path = `Resources/Promos/FE's/${CODE}/Winning/Vault Promo ${S}.docx`;
    const parsed = { funnel: "FE" as const, code: CODE, tier: "winning" as const, format: null, group: null };
    const made = await createVaultPromo({ org: { id: ids.org, name: `Import House ${S}` }, brand: { id: ids.brand, name: `Import Brand ${S}` }, key: path, mainPath: path, parsed, title: `Vault Promo ${S}`, sourceText: "word ".repeat(100) });
    expect(made.queued).toBe(true);
    const promo = await read(made.id);
    expect(promo).toMatchObject({ publisher: null, product: null, gurus: [], publisherRefId: ids.publisher, publicationRefId: ids.publication, registryLinkSource: "auto" });
    expect(promo.guruLinks.map((g) => g.guruId)).toEqual([ids.guru]);
    expect(await platformTx((tx) => tx.auditLog.count({ where: { organizationId: ids.org, action: "promo.created", targetType: "promo", targetId: made.id } }))).toBe(1);
  });
});
