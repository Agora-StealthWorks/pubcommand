import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { platformTx, rawPrisma, tenantDb } from "@pubcommand/db";

// Outside a request: work scheduled for after the response is dropped (Brain notes).
vi.mock("next/server", () => ({ after: () => undefined }));

const { planMerge, mergeRecords, mergeOne } = await import("./merge-records");
const { mergePublications, mergePublishers } = await import("../ispy/merge");
const { clearRegistryCache } = await import("../promo-model/registry-links");

/**
 * "Merge N…" in console → Publications and iSpy → Lists (merge-records.ts): each kind merges into the keeper and moves
 * its children and promos, adds aliases, refuses what must not merge, needs a tick across parents, keeps the editor
 * role on a guru conflict, and audits each merged record. Against the local database; creates everything it needs.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const suffix = randomBytes(4).toString("hex");
const S = suffix.toUpperCase();
const C = S.slice(0, 4);
const ids: Record<string, string> = {};

const audits = (action: string, targetId: string) => platformTx((tx) => tx.platformAuditLog.findMany({ where: { action, targetId }, select: { actorId: true, targetType: true, metadata: true } }));

describe("merging publishers, brands, publications, gurus and lists", () => {
  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    const db = rawPrisma();
    const plan = await db.plan.create({ data: { key: `mg-${suffix}`, name: "Merge test", seatLimit: 5, monthlyPriceCents: 0 } });
    const org = await db.organization.create({ data: { name: `Merge House ${S}`, slug: `mg-${suffix}`, planId: plan.id, seatLimit: 5 } });
    const org2 = await db.organization.create({ data: { name: `Other House ${S}`, slug: `mg2-${suffix}`, planId: plan.id, seatLimit: 5 } });
    const brand = await db.brand.create({ data: { organizationId: org.id, name: `Merge Brand ${S}`, slug: `mg-${suffix}`, niche: "finance" } });
    const user = await db.user.create({ data: { email: `mg-${suffix}@example.com`, name: "Merge staff" } });
    Object.assign(ids, { plan: plan.id, org: org.id, org2: org2.id, brand: brand.id, user: user.id });
    const t = tenantDb(org.id);
    ids.cal1 = (await t.calendarPublication.create({ data: { organizationId: org.id, brandId: brand.id, code: `X${C}`, name: `Setup One ${S}`, slug: `mg1-${suffix}` } })).id;
    ids.cal2 = (await t.calendarPublication.create({ data: { organizationId: org.id, brandId: brand.id, code: `Y${C}`, name: `Setup Two ${S}`, slug: `mg2-${suffix}` } })).id;
    await platformTx(async (tx) => {
      // Publishers: Keep (linked to org) + Dup; Other org publisher.
      ids.pubrKeep = (await tx.ispyPublisher.create({ data: { name: `Keep Publishing ${S}`, type: "INTERNAL", linkedOrganizationId: org.id } })).id;
      ids.pubrDup = (await tx.ispyPublisher.create({ data: { name: `Dup Publishing ${S}`, aliases: [`DP ${S}`], type: "COMPETITOR" } })).id;
      ids.pubrOrg2 = (await tx.ispyPublisher.create({ data: { name: `Org2 Publishing ${S}`, type: "INTERNAL", linkedOrganizationId: org2.id } })).id;
      ids.pubrThird = (await tx.ispyPublisher.create({ data: { name: `Third Publishing ${S}`, type: "COMPETITOR" } })).id;
      ids.dupPub = (await tx.ispyPublication.create({ data: { publisherId: ids.pubrDup, name: `Dup Letter ${S}` } })).id;
      // Brands under Keep, and one under Third.
      ids.brandA = (await tx.ispyBrand.create({ data: { publisherId: ids.pubrKeep, name: `Brand A ${S}` } })).id;
      ids.brandB = (await tx.ispyBrand.create({ data: { publisherId: ids.pubrKeep, name: `Brand B ${S}`, aliases: [`BB ${S}`] } })).id;
      ids.brandThird = (await tx.ispyBrand.create({ data: { publisherId: ids.pubrThird, name: `Brand T ${S}` } })).id;
      ids.inB = (await tx.ispyPublication.create({ data: { publisherId: ids.pubrKeep, brandId: ids.brandB, name: `In Brand B ${S}` } })).id;
      // Publications: P1 (Setup 1, code), P2 (no Setup, other code), P3 (Setup 2), P4 under Third.
      ids.p1 = (await tx.ispyPublication.create({ data: { publisherId: ids.pubrKeep, name: `Pub One ${S}`, code: `X${C}`, linkedCalendarPublicationId: ids.cal1 } })).id;
      ids.p2 = (await tx.ispyPublication.create({ data: { publisherId: ids.pubrKeep, name: `Pub Two ${S}`, code: `Z${C}` } })).id;
      ids.p3 = (await tx.ispyPublication.create({ data: { publisherId: ids.pubrKeep, name: `Pub Three ${S}`, linkedCalendarPublicationId: ids.cal2 } })).id;
      ids.p4 = (await tx.ispyPublication.create({ data: { publisherId: ids.pubrThird, name: `Pub Four ${S}` } })).id;
      ids.l2 = (await tx.ispyList.create({ data: { publisherId: ids.pubrKeep, publicationId: ids.p2, name: `Pub Two Daily ${S}` } })).id;
      // Gurus.
      ids.gKeep = (await tx.ispyGuru.create({ data: { name: `Gary Keeper ${S}` } })).id;
      ids.gDup = (await tx.ispyGuru.create({ data: { name: `G. Keeper ${S}`, aliases: [`GK ${S}`], publisherId: ids.pubrKeep, publisherSource: "staff" } })).id;
      ids.gHealth = (await tx.ispyGuru.create({ data: { name: `Health Guru ${S}`, feed: "HEALTH" } })).id;
      await tx.ispyGuruPublication.createMany({
        data: [
          { guruId: ids.gKeep, publicationId: ids.p1, role: "contributor" },
          { guruId: ids.gDup, publicationId: ids.p1, role: "editor", source: "staff" },
          { guruId: ids.gDup, publicationId: ids.p2, role: "contributor" },
        ],
      });
      // Lists: LA and LB under P1, LC under P3.
      ids.la = (await tx.ispyList.create({ data: { publisherId: ids.pubrKeep, publicationId: ids.p1, name: `List A ${S}` } })).id;
      ids.lb = (await tx.ispyList.create({ data: { publisherId: ids.pubrKeep, publicationId: ids.p1, name: `List B ${S}`, editorialPubCode: `X${C}` } })).id;
      ids.lc = (await tx.ispyList.create({ data: { publisherId: ids.pubrKeep, publicationId: ids.p3, name: `List C ${S}` } })).id;
      await tx.ispyGuruList.create({ data: { guruId: ids.gDup, listId: ids.lb } });
      ids.inboxB = (await tx.ispyInbox.create({ data: { provider: "MANUAL", level: "LIST", publisherId: ids.pubrKeep, publicationId: ids.p1, listId: ids.lb, address: `lb-${suffix}@example.com` } })).id;
      ids.ruleB = (await tx.ispyRoutingRule.create({ data: { publisherId: ids.pubrKeep, publicationId: ids.p1, listId: ids.lb, conditions: [] } })).id;
      for (const n of [1, 2]) {
        await tx.ispyEmail.create({ data: { dedupeKey: `mg-${suffix}-b${n}`, subject: `B ${n}`, fromAddress: "x@example.com", receivedAt: new Date(), publisherId: ids.pubrKeep, publicationId: ids.p1, listId: ids.lb } });
      }
      await tx.ispyEmail.create({ data: { dedupeKey: `mg-${suffix}-c`, subject: "C", fromAddress: "x@example.com", receivedAt: new Date(), publisherId: ids.pubrKeep, publicationId: ids.p3, listId: ids.lc } });
    });
    ids.promoDup = (await t.promo.create({ data: { organizationId: org.id, brandId: brand.id, title: `Promo dup ${S}`, publisherRefId: ids.pubrDup, publicationRefId: ids.dupPub } })).id;
    ids.promoP2 = (await t.promo.create({ data: { organizationId: org.id, brandId: brand.id, title: `Promo p2 ${S}`, publisherRefId: ids.pubrKeep, publicationRefId: ids.p2 } })).id;
    ids.promoP4 = (await t.promo.create({ data: { organizationId: org.id, brandId: brand.id, title: `Promo p4 ${S}`, publisherRefId: ids.pubrThird, publicationRefId: ids.p4 } })).id;
    await t.promoGuru.create({ data: { organizationId: org.id, promoId: ids.promoP2, guruId: ids.gDup, source: "staff" } });
    await t.promoGuru.create({ data: { organizationId: org.id, promoId: ids.promoP4, guruId: ids.gDup } });
    await t.promoGuru.create({ data: { organizationId: org.id, promoId: ids.promoP4, guruId: ids.gKeep } });
    ids.editor = (await t.pubEditor.create({ data: { organizationId: org.id, brandId: brand.id, name: `G Keeper ${S}`, slug: `gk-${suffix}`, ispyGuruId: ids.gDup } })).id;
    clearRegistryCache();
  });

  afterAll(async () => {
    await platformTx(async (tx) => {
      await tx.ispyEmail.deleteMany({ where: { dedupeKey: { startsWith: `mg-${suffix}` } } });
      await tx.ispyInbox.deleteMany({ where: { address: { contains: suffix } } });
      await tx.ispyGuru.deleteMany({ where: { name: { contains: S } } });
      await tx.ispyPublisher.deleteMany({ where: { name: { contains: S } } });
      await tx.mainBrainNote.deleteMany({ where: { key: { startsWith: "registry:" }, title: { contains: S } } });
    });
    await rawPrisma().organization.deleteMany({ where: { id: { in: [ids.org!, ids.org2!] } } });
    await rawPrisma().plan.deleteMany({ where: { id: ids.plan } });
    await rawPrisma().user.deleteMany({ where: { id: ids.user } });
    clearRegistryCache();
  });

  it("publishers: refuses different organizations, suggests the linked one, merges promos and publications, adds aliases, audits", async () => {
    const refused = await planMerge("publisher", [ids.pubrKeep!, ids.pubrOrg2!]);
    expect(refused.refusal).toMatch(/different organizations/);
    const plan = await planMerge("publisher", [ids.pubrDup!, ids.pubrKeep!]);
    expect(plan.defaultKeeperId).toBe(ids.pubrKeep);
    expect(plan.refusal).toBeNull();
    expect(plan.aliasesAdded.sort()).toEqual([`DP ${S}`, `Dup Publishing ${S}`].sort());
    expect(plan.moves.find((m) => m.label === "promo")?.n).toBe(1);
    // The linked publisher must be the keeper.
    expect((await planMerge("publisher", [ids.pubrDup!, ids.pubrKeep!], ids.pubrDup)).refusal).toMatch(/Keep Keep Publishing/);

    const done = await mergeRecords("publisher", [ids.pubrDup!, ids.pubrKeep!], ids.pubrKeep!, ids.user!);
    expect(done.ok).toBe(true);
    expect(done.merged.map((m) => m.id)).toEqual([ids.pubrDup]);
    const [dup, keep, pub, promo] = await platformTx((tx) =>
      Promise.all([
        tx.ispyPublisher.findUnique({ where: { id: ids.pubrDup }, select: { deletedAt: true } }),
        tx.ispyPublisher.findUnique({ where: { id: ids.pubrKeep }, select: { aliases: true } }),
        tx.ispyPublication.findUnique({ where: { id: ids.dupPub }, select: { publisherId: true } }),
        tx.promo.findUnique({ where: { id: ids.promoDup }, select: { publisherRefId: true } }),
      ]),
    );
    expect(dup?.deletedAt).not.toBeNull();
    expect(keep?.aliases).toEqual(expect.arrayContaining([`Dup Publishing ${S}`, `DP ${S}`]));
    expect(pub?.publisherId).toBe(ids.pubrKeep);
    expect(promo?.publisherRefId).toBe(ids.pubrKeep);
    const a = await audits("ispy.publisher.merged", ids.pubrDup!);
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({ actorId: ids.user, targetType: "ispy_publisher", metadata: { into: ids.pubrKeep, via: "merge_popup" } });
  });

  it("brands: only under the same publisher; publications move and the name becomes an alias", async () => {
    expect((await planMerge("brand", [ids.brandA!, ids.brandThird!])).refusal).toMatch(/same publisher/);
    const done = await mergeRecords("brand", [ids.brandA!, ids.brandB!], ids.brandA!, ids.user!);
    expect(done.ok).toBe(true);
    const [a, b, pub] = await platformTx((tx) =>
      Promise.all([
        tx.ispyBrand.findUnique({ where: { id: ids.brandA }, select: { aliases: true } }),
        tx.ispyBrand.findUnique({ where: { id: ids.brandB }, select: { deletedAt: true } }),
        tx.ispyPublication.findUnique({ where: { id: ids.inB }, select: { brandId: true } }),
      ]),
    );
    expect(a?.aliases).toEqual(expect.arrayContaining([`Brand B ${S}`, `BB ${S}`]));
    expect(b?.deletedAt).not.toBeNull();
    expect(pub?.brandId).toBe(ids.brandA);
    expect((await audits("ispy.brand.merged", ids.brandB!))[0]?.metadata).toMatchObject({ into: ids.brandA });
  });

  it("publications: refuses two Setup records, needs a tick across publishers, keeps the keeper's code, moves promos and lists", async () => {
    expect((await planMerge("publication", [ids.p1!, ids.p3!])).refusal).toMatch(/different Publication Setup records/);
    const plan = await planMerge("publication", [ids.p1!, ids.p2!, ids.p4!], ids.p1);
    expect(plan.refusal).toBeNull();
    expect(plan.ack).toMatch(/another publisher/);
    expect(plan.notes.join(" ")).toMatch(new RegExp(`keeps its pub code X${C}.*Z${C}`));
    const untick = await mergeRecords("publication", [ids.p1!, ids.p2!, ids.p4!], ids.p1!, ids.user!);
    expect(untick.error).toMatch(/tick the box/);
    expect(untick.merged).toHaveLength(0);

    const done = await mergeRecords("publication", [ids.p1!, ids.p2!, ids.p4!], ids.p1!, ids.user!, { acknowledged: true });
    expect(done.ok).toBe(true);
    expect(done.merged.map((m) => m.id).sort()).toEqual([ids.p2, ids.p4].sort());
    const [p1, p2, list, promoP2, promoP4] = await platformTx((tx) =>
      Promise.all([
        tx.ispyPublication.findUnique({ where: { id: ids.p1 }, select: { code: true, aliases: true, linkedCalendarPublicationId: true } }),
        tx.ispyPublication.findUnique({ where: { id: ids.p2 }, select: { deletedAt: true } }),
        tx.ispyList.findUnique({ where: { id: ids.l2 }, select: { publicationId: true } }),
        tx.promo.findUnique({ where: { id: ids.promoP2 }, select: { publicationRefId: true } }),
        tx.promo.findUnique({ where: { id: ids.promoP4 }, select: { publicationRefId: true, publisherRefId: true } }),
      ]),
    );
    expect(p1).toMatchObject({ code: `X${C}`, linkedCalendarPublicationId: ids.cal1 });
    expect(p1?.aliases).toEqual(expect.arrayContaining([`Pub Two ${S}`, `Pub Four ${S}`]));
    expect(p2?.deletedAt).not.toBeNull();
    expect(list?.publicationId).toBe(ids.p1);
    expect(promoP2?.publicationRefId).toBe(ids.p1);
    expect(promoP4).toEqual({ publicationRefId: ids.p1, publisherRefId: ids.pubrKeep });
    expect(await audits("ispy.publication.merged", ids.p4!)).toHaveLength(1);
  });

  it("gurus: refuses other feeds; the editor role wins a conflict; promos, lists and Setup editors move; aliases and publisher", async () => {
    expect((await planMerge("guru", [ids.gKeep!, ids.gHealth!])).refusal).toMatch(/different feeds/);
    const done = await mergeRecords("guru", [ids.gKeep!, ids.gDup!], ids.gKeep!, ids.user!);
    expect(done.ok).toBe(true);
    const [keep, dup, links, promoLinks, editor, listLinks] = await platformTx((tx) =>
      Promise.all([
        tx.ispyGuru.findUnique({ where: { id: ids.gKeep }, select: { aliases: true, publisherId: true, publisherSource: true } }),
        tx.ispyGuru.findUnique({ where: { id: ids.gDup }, select: { isIgnored: true } }),
        tx.ispyGuruPublication.findMany({ where: { guruId: { in: [ids.gKeep!, ids.gDup!] } }, select: { guruId: true, publicationId: true, role: true } }),
        tx.promoGuru.findMany({ where: { guruId: { in: [ids.gKeep!, ids.gDup!] } }, select: { guruId: true, promoId: true } }),
        tx.pubEditor.findUnique({ where: { id: ids.editor }, select: { ispyGuruId: true } }),
        tx.ispyGuruList.findMany({ where: { guruId: { in: [ids.gKeep!, ids.gDup!] } }, select: { guruId: true, listId: true } }),
      ]),
    );
    expect(keep?.aliases).toEqual(expect.arrayContaining([`G. Keeper ${S}`, `GK ${S}`]));
    expect(keep).toMatchObject({ publisherId: ids.pubrKeep, publisherSource: "staff" });
    expect(dup?.isIgnored).toBe(true);
    // p2 was merged into p1 above, so the keeper's only publication link is p1, as editor.
    expect(links).toEqual([{ guruId: ids.gKeep, publicationId: ids.p1, role: "editor" }]);
    expect(promoLinks.map((l) => `${l.guruId}:${l.promoId}`).sort()).toEqual([`${ids.gKeep}:${ids.promoP2}`, `${ids.gKeep}:${ids.promoP4}`].sort());
    expect(editor?.ispyGuruId).toBe(ids.gKeep);
    expect(listLinks).toEqual([{ guruId: ids.gKeep, listId: ids.lb }]);
    expect((await audits("ispy.guru.merged", ids.gDup!))[0]).toMatchObject({ targetType: "ispy_guru", metadata: { into: ids.gKeep } });
  });

  it("lists: emails, inboxes, rules and guru links move; other publications need a tick; synonyms added", async () => {
    const plan = await planMerge("list", [ids.la!, ids.lb!]);
    expect(plan.defaultKeeperId).toBe(ids.lb);
    expect(plan.moves.find((m) => m.label === "email")?.n ?? 0).toBe(0);
    const done = await mergeRecords("list", [ids.la!, ids.lb!], ids.la!, ids.user!);
    expect(done.ok).toBe(true);
    const [la, lb, emails, inbox, rule, guruLinks] = await platformTx((tx) =>
      Promise.all([
        tx.ispyList.findUnique({ where: { id: ids.la }, select: { synonyms: true, editorialPubCode: true } }),
        tx.ispyList.findUnique({ where: { id: ids.lb }, select: { deletedAt: true } }),
        tx.ispyEmail.count({ where: { listId: ids.la } }),
        tx.ispyInbox.findUnique({ where: { id: ids.inboxB }, select: { listId: true } }),
        tx.ispyRoutingRule.findUnique({ where: { id: ids.ruleB }, select: { listId: true } }),
        tx.ispyGuruList.findMany({ where: { listId: ids.la }, select: { guruId: true } }),
      ]),
    );
    expect(la).toMatchObject({ synonyms: [`List B ${S}`], editorialPubCode: `X${C}` });
    expect(lb?.deletedAt).not.toBeNull();
    expect(emails).toBe(2);
    expect(inbox?.listId).toBe(ids.la);
    expect(rule?.listId).toBe(ids.la);
    expect(guruLinks).toEqual([{ guruId: ids.gKeep }]);
    expect((await audits("ispy.list.merged", ids.lb!))[0]).toMatchObject({ targetType: "ispy_list", metadata: { into: ids.la, moved: { emails: 2 } } });

    // List C is in another publication: a tick first, then its mail moves to List A's publication.
    expect((await planMerge("list", [ids.la!, ids.lc!], ids.la)).ack).toMatch(/another publication/);
    expect((await mergeRecords("list", [ids.la!, ids.lc!], ids.la!, ids.user!)).error).toMatch(/tick the box/);
    const moved = await mergeRecords("list", [ids.la!, ids.lc!], ids.la!, ids.user!, { acknowledged: true });
    expect(moved.ok).toBe(true);
    const email = await platformTx((tx) => tx.ispyEmail.findUnique({ where: { dedupeKey: `mg-${suffix}-c` }, select: { listId: true, publicationId: true } }));
    expect(email).toEqual({ listId: ids.la, publicationId: ids.p1 });
  });

  it("publications linked to different organizations or PubCommand brands are refused", async () => {
    const brand2 = await rawPrisma().brand.create({ data: { organizationId: ids.org!, name: `Second Brand ${S}`, slug: `mgb2-${suffix}`, niche: "finance" } });
    const [o1, o2, b1, b2] = await platformTx(async (tx) => {
      const make = (name: string, data: object) => tx.ispyPublication.create({ data: { publisherId: ids.pubrThird!, name: `${name} ${S}`, ...data } }).then((p) => p.id);
      return Promise.all([
        make("Org One Letter", { linkedOrganizationId: ids.org }),
        make("Org Two Letter", { linkedOrganizationId: ids.org2 }),
        make("Brand One Letter", { linkedBrandId: ids.brand }),
        make("Brand Two Letter", { linkedBrandId: brand2.id }),
      ]);
    });
    expect((await planMerge("publication", [o1, o2])).refusal).toMatch(/different organizations/);
    expect((await planMerge("publication", [b1, b2])).refusal).toMatch(/different PubCommand brands/);
    const done = await mergeRecords("publication", [o1, o2], o1, ids.user!);
    expect(done.merged).toHaveLength(0);
    expect(done.error).toMatch(/different organizations/);
  });

  it("feeds: publishers, publications and lists never merge across FinPub and Health, here or on Manage", async () => {
    const { fin, health, finPub, healthPub, finList, healthList } = await platformTx(async (tx) => {
      const fin = (await tx.ispyPublisher.create({ data: { name: `Fin Feed ${S}`, feed: "FINPUB" } })).id;
      const health = (await tx.ispyPublisher.create({ data: { name: `Health Feed ${S}`, feed: "HEALTH" } })).id;
      const finPub = (await tx.ispyPublication.create({ data: { publisherId: fin, name: `Fin Feed Letter ${S}` } })).id;
      const healthPub = (await tx.ispyPublication.create({ data: { publisherId: health, name: `Health Feed Letter ${S}` } })).id;
      const finList = (await tx.ispyList.create({ data: { publisherId: fin, publicationId: finPub, name: `Fin Feed List ${S}` } })).id;
      const healthList = (await tx.ispyList.create({ data: { publisherId: health, publicationId: healthPub, name: `Health Feed List ${S}` } })).id;
      return { fin, health, finPub, healthPub, finList, healthList };
    });
    expect((await planMerge("publisher", [fin, health])).refusal).toMatch(/different feeds/);
    expect((await planMerge("publication", [finPub, healthPub])).refusal).toMatch(/different feeds/);
    expect((await planMerge("list", [finList, healthList])).refusal).toMatch(/different feeds/);
    expect(await mergePublishers(health, fin, ids.user!)).toEqual({ error: expect.stringMatching(/different feeds/) });
    expect(await mergePublications(healthPub, finPub, ids.user!)).toEqual({ error: expect.stringMatching(/different feeds/) });
    const [p, pub] = await platformTx((tx) => Promise.all([tx.ispyPublisher.findUnique({ where: { id: health } }), tx.ispyPublication.findUnique({ where: { id: healthPub } })]));
    expect(p?.deletedAt).toBeNull();
    expect(pub?.deletedAt).toBeNull();
  });

  it("each merge checks the rules again on the live rows: a stale plan never merges", async () => {
    const [keep, dup] = await platformTx(async (tx) =>
      Promise.all([
        tx.ispyGuru.create({ data: { name: `Stale Keep ${S}` } }).then((g) => g.id),
        tx.ispyGuru.create({ data: { name: `Stale Dup ${S}` } }).then((g) => g.id),
      ]),
    );
    expect((await planMerge("guru", [keep, dup], keep)).refusal).toBeNull();
    // After the plan, the duplicate moved to the Health feed.
    await platformTx((tx) => tx.ispyGuru.update({ where: { id: dup }, data: { feed: "HEALTH" } }));
    expect(await mergeOne("guru", dup, keep, ids.user!, false)).toMatch(/different feeds/);
    expect((await platformTx((tx) => tx.ispyGuru.findUnique({ where: { id: dup }, select: { isIgnored: true } })))?.isIgnored).toBe(false);
    // A tick the plan needed is checked again too.
    const [x, y] = await platformTx(async (tx) =>
      Promise.all([
        tx.ispyList.create({ data: { publisherId: ids.pubrKeep!, publicationId: ids.p1, name: `Tick X ${S}` } }).then((l) => l.id),
        tx.ispyList.create({ data: { publisherId: ids.pubrKeep!, publicationId: ids.p3, name: `Tick Y ${S}` } }).then((l) => l.id),
      ]),
    );
    expect(await mergeOne("list", y, x, ids.user!, false)).toMatch(/needs the tick/);
    expect((await platformTx((tx) => tx.ispyList.findUnique({ where: { id: y }, select: { deletedAt: true } })))?.deletedAt).toBeNull();
  });

  it("gurus: the duplicate's secondary publishers, primary gurus and secondary-voice flag are kept", async () => {
    const [keep, dup, voice] = await platformTx(async (tx) => {
      const voice = (await tx.ispyGuru.create({ data: { name: `Lead Voice ${S}` } })).id;
      const keep = (await tx.ispyGuru.create({ data: { name: `Extras Keep ${S}`, secondaryPublisherIds: [ids.pubrThird!], primaryGuruIds: [] } })).id;
      const dup = (await tx.ispyGuru.create({ data: { name: `Extras Dup ${S}`, secondaryPublisherIds: [ids.pubrKeep!, ids.pubrThird!], primaryGuruIds: [voice], isSecondaryVoice: true } })).id;
      return [keep, dup, voice];
    });
    const done = await mergeRecords("guru", [keep, dup], keep, ids.user!);
    expect(done.ok).toBe(true);
    const row = await platformTx((tx) => tx.ispyGuru.findUnique({ where: { id: keep }, select: { secondaryPublisherIds: true, primaryGuruIds: true, isSecondaryVoice: true } }));
    expect(new Set(row?.secondaryPublisherIds)).toEqual(new Set([ids.pubrThird, ids.pubrKeep]));
    expect(row?.primaryGuruIds).toEqual([voice]);
    expect(row?.isSecondaryVoice).toBe(true);
  });
});
