import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { platformTx, rawPrisma, tenantDb } from "@pubcommand/db";

// Outside a request: work scheduled for after the response is dropped (Brain notes, the link job).
vi.mock("next/server", () => ({ after: () => undefined }));

const { bulkRemove, undoBulkRemove, MAX_PROMOS_PER_RECORD } = await import("./bulk");
const { quickAddBrand, quickAddGuru, quickAddPublication, quickAddPublisher } = await import("./quick-add");
const { readRecordDirectory } = await import("./records");
const { publicationNote } = await import("./brain-notes");
const { loadPublicationProfile } = await import("./records");
const { clearRegistryCache } = await import("../promo-model/registry-links");

/**
 * Console → Publications bulk remove (soft delete / ignore, promo links cleared, audited, undo), quick add (creates,
 * refuses duplicates by name or alias, enforces the publisher and pub code rules) and "contributors don't count"
 * (directory counts, totals and Brain notes), against the local database. Creates everything it needs; no seed data.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const suffix = randomBytes(4).toString("hex");
const S = suffix.toUpperCase();
const ids = { plan: "", org: "", brand: "", user: "", other: "", publisher: "", second: "", pubA: "", pubB: "", pubOther: "", editor: "", contributor: "", gone: "", promo: "", inbox: "" };

const audits = (action: string, targetId: string) => platformTx((tx) => tx.platformAuditLog.findMany({ where: { action, targetId }, select: { actorId: true, targetType: true, metadata: true } }));

describe("publications bulk remove, quick add and contributors", () => {
  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    const db = rawPrisma();
    const plan = await db.plan.create({ data: { key: `pb-${suffix}`, name: "Bulk test", seatLimit: 5, monthlyPriceCents: 0 } });
    const org = await db.organization.create({ data: { name: `Bulk House ${S}`, slug: `pb-${suffix}`, planId: plan.id, seatLimit: 5 } });
    const brand = await db.brand.create({ data: { organizationId: org.id, name: `Bulk Brand ${S}`, slug: `pb-${suffix}`, niche: "finance" } });
    const user = await db.user.create({ data: { email: `pb-${suffix}@example.com`, name: "Bulk staff" } });
    const other = await db.user.create({ data: { email: `pb2-${suffix}@example.com`, name: "Other staff" } });
    Object.assign(ids, { plan: plan.id, org: org.id, brand: brand.id, user: user.id, other: other.id });
    await platformTx(async (tx) => {
      ids.publisher = (await tx.ispyPublisher.create({ data: { name: `Bulk Publishing ${S}`, aliases: [`BP Alias ${S}`], type: "COMPETITOR" } })).id;
      ids.second = (await tx.ispyPublisher.create({ data: { name: `Second Publishing ${S}`, type: "COMPETITOR" } })).id;
      ids.pubA = (await tx.ispyPublication.create({ data: { publisherId: ids.publisher, name: `Alpha Letter ${S}`, code: `A${S.slice(0, 5)}` } })).id;
      ids.pubB = (await tx.ispyPublication.create({ data: { publisherId: ids.publisher, name: `Beta Letter ${S}`, aliases: [`Beta Alias ${S}`] } })).id;
      ids.pubOther = (await tx.ispyPublication.create({ data: { publisherId: ids.second, name: `Other Letter ${S}` } })).id;
      ids.editor = (await tx.ispyGuru.create({ data: { name: `Ed Itor ${S}`, publisherId: ids.publisher } })).id;
      ids.contributor = (await tx.ispyGuru.create({ data: { name: `Con Tributor ${S}`, publisherId: ids.publisher } })).id;
      ids.gone = (await tx.ispyGuru.create({ data: { name: `Gone Guru ${S}`, aliases: [`GG ${S}`], publisherId: ids.publisher } })).id;
      await tx.ispyGuruPublication.createMany({
        data: [
          { guruId: ids.editor, publicationId: ids.pubA, role: "editor" },
          { guruId: ids.editor, publicationId: ids.pubB, role: "contributor" },
          { guruId: ids.contributor, publicationId: ids.pubA, role: "contributor" },
          { guruId: ids.contributor, publicationId: ids.pubB, role: "contributor" },
          { guruId: ids.gone, publicationId: ids.pubB, role: "editor" },
        ],
      });
      ids.inbox = (await tx.ispyInbox.create({ data: { provider: "machinemail", level: "PUBLICATION", publisherId: ids.publisher, publicationId: ids.pubB, address: `beta-${suffix}@example.com`, status: "ACTIVE", lastMessageAt: new Date() } })).id;
    });
    const t = tenantDb(org.id);
    ids.promo = (await t.promo.create({ data: { organizationId: org.id, brandId: brand.id, title: `Bulk promo ${S}`, publisherRefId: ids.publisher, publicationRefId: ids.pubB, registryLinkSource: "staff" } })).id;
    await t.promoGuru.create({ data: { organizationId: org.id, promoId: ids.promo, guruId: ids.gone, source: "staff" } });
    clearRegistryCache();
  });

  afterAll(async () => {
    await platformTx(async (tx) => {
      await tx.ispyInbox.deleteMany({ where: { address: `beta-${suffix}@example.com` } });
      await tx.ispyGuru.deleteMany({ where: { name: { contains: S } } });
      await tx.ispyPublisher.deleteMany({ where: { name: { contains: S } } });
      await tx.mainBrainNote.deleteMany({ where: { key: { startsWith: "registry:" }, title: { contains: S } } });
    });
    await rawPrisma().organization.deleteMany({ where: { id: ids.org } });
    await rawPrisma().plan.deleteMany({ where: { id: ids.plan } });
    await rawPrisma().user.deleteMany({ where: { id: { in: [ids.user, ids.other] } } });
    clearRegistryCache();
  });

  it("contributors never count as gurus: directory counts, totals and the publication's Brain note", async () => {
    const dir = await readRecordDirectory();
    const pubA = dir.publications.find((p) => p.id === ids.pubA)!;
    const pubB = dir.publications.find((p) => p.id === ids.pubB)!;
    // A: one editor (the contributor is not counted). B: one editor (Gone); Ed Itor contributes there and is not counted.
    expect(pubA.counts.gurus).toBe(1);
    expect(pubB.counts.gurus).toBe(1);
    // The publisher: its editors only (Ed Itor, Gone Guru), never the contributor-only guru.
    expect(dir.publishers.find((p) => p.id === ids.publisher)!.counts.gurus).toBe(2);
    expect(dir.gurus.find((g) => g.id === ids.contributor)).toMatchObject({ contributorOnly: true });
    // A guru's publication count is the publications it edits.
    expect(dir.gurus.find((g) => g.id === ids.editor)!.counts.publications).toBe(1);
    const profile = await loadPublicationProfile(ids.pubA, { recent: 0 });
    const note = publicationNote(profile!);
    expect(note.body).toContain(`Ed Itor ${S}`);
    expect(note.body).not.toContain(`Con Tributor ${S}`);
    expect(note.body).not.toContain("## Contributors");
  });

  it("bulk remove soft-deletes publications, clears promo links, retires inboxes, audits each, and undo restores them", async () => {
    const result = await bulkRemove("publication", [ids.pubB, ids.pubB, "00000000-0000-4000-8000-000000000000"], ids.user);
    expect(result.removed.map((r) => r.id)).toEqual([ids.pubB]);
    expect(result.skipped).toHaveLength(1);
    expect(result.promosUnlinked).toBe(1);
    const pub = await platformTx((tx) => tx.ispyPublication.findUniqueOrThrow({ where: { id: ids.pubB }, select: { deletedAt: true } }));
    expect(pub.deletedAt).not.toBeNull();
    const promo = await platformTx((tx) => tx.promo.findUniqueOrThrow({ where: { id: ids.promo }, select: { publicationRefId: true, publisherRefId: true, deletedAt: true, registryLinkSource: true } }));
    // The promo keeps its row and its publisher; the publication link clears, and so does its link source, so the link
    // job matches it again (Unlinked promo fields).
    expect(promo).toEqual({ publicationRefId: null, publisherRefId: ids.publisher, deletedAt: null, registryLinkSource: null });
    expect((await platformTx((tx) => tx.ispyInbox.findUniqueOrThrow({ where: { id: ids.inbox }, select: { status: true } }))).status).toBe("RETIRED");
    // Guru links stay (no cascade).
    expect(await platformTx((tx) => tx.ispyGuruPublication.count({ where: { publicationId: ids.pubB } }))).toBe(3);
    const removed = await audits("ispy.publication.removed", ids.pubB);
    expect(removed).toHaveLength(1);
    expect(removed[0]).toMatchObject({ actorId: ids.user, targetType: "ispy_publication", metadata: { batch: result.batch, promosUnlinked: 1 } });
    const orgAudit = await tenantDb(ids.org).auditLog.findFirst({ where: { action: "promo.registry_unlinked", targetId: ids.promo }, select: { targetType: true } });
    expect(orgAudit).toEqual({ targetType: "promo" });
    expect((await readRecordDirectory()).publications.some((p) => p.id === ids.pubB)).toBe(false);

    // Only the person who removed them may undo.
    expect(await undoBulkRemove(result.batch, ids.other)).toMatchObject({ ok: false });
    expect(await undoBulkRemove(result.batch, ids.user)).toEqual({ ok: true, kind: "publication", restored: 1, linksRestored: 1, skipped: [] });
    expect((await platformTx((tx) => tx.ispyPublication.findUniqueOrThrow({ where: { id: ids.pubB }, select: { deletedAt: true } }))).deletedAt).toBeNull();
    expect(await platformTx((tx) => tx.promo.findUniqueOrThrow({ where: { id: ids.promo }, select: { publicationRefId: true, registryLinkSource: true } }))).toEqual({ publicationRefId: ids.pubB, registryLinkSource: "staff" });
    expect((await platformTx((tx) => tx.ispyInbox.findUniqueOrThrow({ where: { id: ids.inbox }, select: { status: true } }))).status).toBe("ACTIVE");
    expect(await audits("ispy.publication.restored", ids.pubB)).toHaveLength(1);
    // Once.
    expect(await undoBulkRemove(result.batch, ids.user)).toEqual({ ok: false, error: "Already undone." });
  });

  it("bulk remove ignores gurus, removes their promo links, and undo puts them back", async () => {
    const result = await bulkRemove("guru", [ids.gone], ids.user);
    expect(result.removed).toHaveLength(1);
    expect(result.promosUnlinked).toBe(1);
    expect((await platformTx((tx) => tx.ispyGuru.findUniqueOrThrow({ where: { id: ids.gone }, select: { isIgnored: true } }))).isIgnored).toBe(true);
    expect(await platformTx((tx) => tx.promoGuru.count({ where: { promoId: ids.promo } }))).toBe(0);
    expect((await platformTx((tx) => tx.promo.findUniqueOrThrow({ where: { id: ids.promo }, select: { registryLinkSource: true } }))).registryLinkSource).toBeNull();
    // Its links to publications stay (no cascade); the promo row stays.
    expect(await platformTx((tx) => tx.ispyGuruPublication.count({ where: { guruId: ids.gone } }))).toBe(1);
    expect(await platformTx((tx) => tx.promo.count({ where: { id: ids.promo, deletedAt: null } }))).toBe(1);
    expect(await audits("ispy.guru.removed", ids.gone)).toEqual([expect.objectContaining({ targetType: "ispy_guru" })]);
    const dir = await readRecordDirectory();
    expect(dir.gurus.some((g) => g.id === ids.gone)).toBe(false);
    // A removed guru does not count on its publication any more.
    expect(dir.publications.find((p) => p.id === ids.pubB)!.counts.gurus).toBe(0);

    expect(await undoBulkRemove(result.batch, ids.user)).toMatchObject({ ok: true, kind: "guru", restored: 1, linksRestored: 1 });
    expect((await platformTx((tx) => tx.ispyGuru.findUniqueOrThrow({ where: { id: ids.gone }, select: { isIgnored: true } }))).isIgnored).toBe(false);
    expect(await platformTx((tx) => tx.promoGuru.findMany({ where: { promoId: ids.promo }, select: { guruId: true, source: true } }))).toEqual([{ guruId: ids.gone, source: "staff" }]);
    expect((await platformTx((tx) => tx.promo.findUniqueOrThrow({ where: { id: ids.promo }, select: { registryLinkSource: true } }))).registryLinkSource).toBe("staff");
  });

  it("undo skips a record whose pub code or name a live record took meanwhile (never a duplicate or a code clash)", async () => {
    const code = `A${S.slice(0, 5)}`;
    const removed = await bulkRemove("publication", [ids.pubA], ids.user);
    expect(removed.removed).toHaveLength(1);
    const twin = await platformTx((tx) => tx.ispyPublication.create({ data: { publisherId: ids.publisher, name: `Alpha Two ${S}`, code } }));
    const undo = await undoBulkRemove(removed.batch, ids.user);
    expect(undo).toMatchObject({ ok: true, restored: 0, skipped: [{ id: ids.pubA, reason: `${code} now belongs to Alpha Two ${S}` }] });
    expect((await platformTx((tx) => tx.ispyPublication.findUniqueOrThrow({ where: { id: ids.pubA }, select: { deletedAt: true } }))).deletedAt).not.toBeNull();
    expect(await platformTx((tx) => tx.ispyPublication.count({ where: { publisherId: ids.publisher, code, deletedAt: null } }))).toBe(1);
    // A live record with its name blocks it too.
    await platformTx(async (tx) => {
      await tx.ispyPublication.update({ where: { id: twin.id }, data: { name: `Alpha Letter ${S}`, code: null } });
      await tx.ispyPublication.update({ where: { id: ids.pubA }, data: { deletedAt: null } });
    });
    const again = await bulkRemove("publication", [ids.pubA], ids.user);
    expect(await undoBulkRemove(again.batch, ids.user)).toMatchObject({ ok: true, restored: 0, skipped: [{ reason: `Alpha Letter ${S} now has its name under Bulk Publishing ${S}` }] });
    await platformTx(async (tx) => {
      await tx.ispyPublication.update({ where: { id: twin.id }, data: { deletedAt: new Date() } });
      await tx.ispyPublication.update({ where: { id: ids.pubA }, data: { deletedAt: null } });
    });
  });

  it("a publisher with live records under it is not removed; an empty one is", async () => {
    const blocked = await bulkRemove("publisher", [ids.publisher], ids.user);
    expect(blocked.removed).toHaveLength(0);
    expect(blocked.skipped[0]!.reason).toContain("remove or move its publications first");
    expect((await platformTx((tx) => tx.ispyPublisher.findUniqueOrThrow({ where: { id: ids.publisher }, select: { deletedAt: true } }))).deletedAt).toBeNull();
    const empty = await platformTx((tx) => tx.ispyPublisher.create({ data: { name: `Empty Press ${S}`, type: "COMPETITOR" } }));
    expect((await bulkRemove("publisher", [empty.id], ids.user)).removed).toEqual([{ id: empty.id, name: `Empty Press ${S}` }]);
  });

  it("refuses a removal whose undo would be incomplete (too many linked promos)", async () => {
    const pub = await platformTx((tx) => tx.ispyPublication.create({ data: { publisherId: ids.second, name: `Busy Letter ${S}` } }));
    await platformTx((tx) => tx.promo.createMany({ data: Array.from({ length: MAX_PROMOS_PER_RECORD + 1 }, (_, i) => ({ organizationId: ids.org, brandId: ids.brand, title: `Busy ${i} ${S}`, publicationRefId: pub.id })) }));
    const r = await bulkRemove("publication", [pub.id], ids.user);
    expect(r.refused).toContain("Remove fewer at a time");
    expect(r.removed).toHaveLength(0);
    expect((await platformTx((tx) => tx.ispyPublication.findUniqueOrThrow({ where: { id: pub.id }, select: { deletedAt: true } }))).deletedAt).toBeNull();
    expect(await platformTx((tx) => tx.promo.count({ where: { publicationRefId: pub.id } }))).toBe(MAX_PROMOS_PER_RECORD + 1);
  });

  it("quick add creates records, refuses duplicates by name or alias, and enforces the publisher and code rules", async () => {
    // Publisher: a duplicate by alias (case and "the" ignored) is refused with a link to the one that exists.
    const dupPublisher = await quickAddPublisher({ name: `The bp alias ${S}`, type: "COMPETITOR", feed: "FINPUB", organizationId: null }, ids.user);
    expect(dupPublisher).toMatchObject({ ok: false, exists: { kind: "publisher", id: ids.publisher, href: `/publications/publishers/${ids.publisher}` } });
    const made = await quickAddPublisher({ name: `Quick Press ${S}`, type: "COMPETITOR", feed: "FINPUB", organizationId: null }, ids.user);
    expect(made).toMatchObject({ ok: true });
    const pressId = (made as { id: string }).id;
    expect((made as { href: string }).href).toBe(`/publications/publishers/${pressId}`);
    expect(await audits("ispy.publisher.created", pressId)).toEqual([expect.objectContaining({ metadata: expect.objectContaining({ via: "quick_add" }) })]);

    // Brand: needs a publisher; a duplicate name within the publisher is refused.
    expect(await quickAddBrand({ name: `Quick Brand ${S}`, publisherId: null }, ids.user)).toMatchObject({ ok: false, error: expect.stringContaining("publisher") });
    const brand = await quickAddBrand({ name: `Quick Brand ${S}`, publisherId: pressId }, ids.user);
    expect(brand).toMatchObject({ ok: true });
    expect(await quickAddBrand({ name: `quick brand ${S}`, publisherId: pressId }, ids.user)).toMatchObject({ ok: false, exists: { kind: "brand" } });

    // Publication: publisher required; duplicate name or alias refused; a pub code taken under the publisher refused.
    expect(await quickAddPublication({ name: `Gamma ${S}`, publisherId: null, brandId: null, code: "", funnel: "", editorGuruId: null }, ids.user)).toMatchObject({ ok: false });
    expect(await quickAddPublication({ name: `Beta Alias ${S}`, publisherId: ids.publisher, brandId: null, code: "", funnel: "", editorGuruId: null }, ids.user)).toMatchObject({ ok: false, exists: { kind: "publication", id: ids.pubB } });
    expect(await quickAddPublication({ name: `Gamma ${S}`, publisherId: ids.publisher, brandId: null, code: `a${S.slice(0, 5).toLowerCase()}`, funnel: "", editorGuruId: null }, ids.user)).toMatchObject({ ok: false, error: expect.stringContaining("already has the pub code") });
    // A brand of another publisher is refused.
    expect(await quickAddPublication({ name: `Gamma ${S}`, publisherId: ids.publisher, brandId: (brand as { id: string }).id, code: "", funnel: "", editorGuruId: null }, ids.user)).toMatchObject({ ok: false });
    const gamma = await quickAddPublication({ name: `Gamma ${S}`, publisherId: ids.publisher, brandId: null, code: `g${S.slice(0, 5).toLowerCase()}`, funnel: "back_end", editorGuruId: ids.editor }, ids.user);
    expect(gamma).toMatchObject({ ok: true });
    const gammaId = (gamma as { id: string }).id;
    const row = await platformTx((tx) => tx.ispyPublication.findUniqueOrThrow({ where: { id: gammaId }, select: { code: true, funnel: true, publisherId: true } }));
    expect(row).toEqual({ code: `G${S.slice(0, 5)}`, funnel: "back_end", publisherId: ids.publisher });
    expect(await platformTx((tx) => tx.ispyGuruPublication.findUnique({ where: { guruId_publicationId: { guruId: ids.editor, publicationId: gammaId } }, select: { role: true, source: true } }))).toEqual({ role: "editor", source: "staff" });
    expect(await audits("ispy.publication.created", gammaId)).toHaveLength(1);
    // The same code is free under another publisher.
    expect(await quickAddPublication({ name: `Gamma ${S}`, publisherId: ids.second, brandId: null, code: `G${S.slice(0, 5)}`, funnel: "", editorGuruId: null }, ids.user)).toMatchObject({ ok: true });

    // Guru: publisher required (one per guru); a duplicate by alias is refused; it edits only its publisher's publications.
    expect(await quickAddGuru({ name: `New Guru ${S}`, publisherId: null, editorOf: [] }, ids.user)).toMatchObject({ ok: false });
    expect(await quickAddGuru({ name: `gg ${S}`, publisherId: ids.publisher, editorOf: [] }, ids.user)).toMatchObject({ ok: false, exists: { kind: "guru", id: ids.gone } });
    expect(await quickAddGuru({ name: `New Guru ${S}`, publisherId: ids.publisher, editorOf: [ids.pubOther] }, ids.user)).toMatchObject({ ok: false });
    const guru = await quickAddGuru({ name: `New Guru ${S}`, publisherId: ids.publisher, editorOf: [ids.pubA] }, ids.user);
    expect(guru).toMatchObject({ ok: true });
    const guruId = (guru as { id: string }).id;
    expect(await platformTx((tx) => tx.ispyGuru.findUniqueOrThrow({ where: { id: guruId }, select: { publisherId: true, publisherSource: true } }))).toEqual({ publisherId: ids.publisher, publisherSource: "staff" });
    expect(await platformTx((tx) => tx.ispyGuruPublication.findMany({ where: { guruId }, select: { publicationId: true, role: true } }))).toEqual([{ publicationId: ids.pubA, role: "editor" }]);
  });
});
