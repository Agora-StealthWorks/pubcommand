import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { platformTx, rawPrisma, tenantDb } from "@pubcommand/db";

// Outside a request: work scheduled for after the response is dropped (Brain teaching, website refreshes).
vi.mock("next/server", () => ({ after: () => undefined }));

const { loadRecordDirectory, loadGuruProfile, loadPublicationProfile, loadPublisherProfile, loadBrandProfile } = await import("./records");
const { linkOrganizationToPublisher, unlinkOrganizationPublisher, loadOrganizationPublisherLink } = await import("./link");
const { recordNoteKey, syncRecordNote, syncRelatedNotes } = await import("./brain-notes");
const { editPublicationIdentity, editPublicationSetup, editPublisher } = await import("./edit");
const { clearRegistryCache } = await import("../promo-model/registry-links");
const { syncRecordsToPublications } = await import("../ispy/structure");
const { provisionFromPublicationSetup } = await import("../ispy/admin");
const { savePublicationRecord, formFrom } = await import("../pubsetup/records");
const { PUBLICATION_FIELDS } = await import("../../../../../modules/pubsetup/fields");

/**
 * Publication records against the local database: directory counts, profiles (recent emails and promos, the guru
 * email rule), Link to publisher (brands and every Publication Setup record provisioned, the previous publisher
 * unlinked, idempotent, audited), profile edits writing to the owner tables, and the per-record Brain notes.
 * Creates everything it needs; no seed data.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const suffix = randomBytes(4).toString("hex");
const S = suffix.toUpperCase();
const ids = { plan: "", org: "", brand: "", user: "", old: "", target: "", other: "", otherPub: "", guru: "", list: "", cal1: "", cal2: "" };
const day = 86_400_000;

describe("publication records", () => {
  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    const db = rawPrisma();
    const plan = await db.plan.create({ data: { key: `pr-${suffix}`, name: "Records test", seatLimit: 5, monthlyPriceCents: 0 } });
    const org = await db.organization.create({ data: { name: `Records House ${S}`, slug: `pr-${suffix}`, planId: plan.id, seatLimit: 5 } });
    // A brand in no publishing niche and no iSpy app: linking must still bring it in.
    const brand = await db.brand.create({ data: { organizationId: org.id, name: `Records Brand ${S}`, slug: `pr-${suffix}`, niche: "general" } });
    const user = await db.user.create({ data: { email: `pr-${suffix}@example.com`, name: "Records staff" } });
    Object.assign(ids, { plan: plan.id, org: org.id, brand: brand.id, user: user.id });
    const t = tenantDb(org.id);
    ids.cal1 = (await t.calendarPublication.create({ data: { organizationId: org.id, brandId: brand.id, code: `R1${S.slice(0, 4)}`, name: `Records Daily ${S}`, slug: `records-daily-${suffix}`, tagline: "Old tagline" } })).id;
    ids.cal2 = (await t.calendarPublication.create({ data: { organizationId: org.id, brandId: brand.id, code: `R2${S.slice(0, 4)}`, name: `Records Weekly ${S}`, slug: `records-weekly-${suffix}` } })).id;
    await platformTx(async (tx) => {
      ids.old = (await tx.ispyPublisher.create({ data: { name: `Old Link ${S}`, type: "INTERNAL", linkedOrganizationId: org.id } })).id;
      ids.target = (await tx.ispyPublisher.create({ data: { name: `Target House ${S}`, type: "COMPETITOR" } })).id;
      ids.other = (await tx.ispyPublisher.create({ data: { name: `Other House ${S}`, type: "COMPETITOR", feed: "HEALTH" } })).id;
      ids.otherPub = (await tx.ispyPublication.create({ data: { publisherId: ids.other, name: `Other Letter ${S}`, code: `OL${S.slice(0, 4)}` } })).id;
      ids.guru = (await tx.ispyGuru.create({ data: { name: `Records Guru ${S}`, aliases: [`RG ${S}`], publisherId: ids.other, feed: "HEALTH" } })).id;
      ids.list = (await tx.ispyList.create({ data: { publisherId: ids.other, publicationId: ids.otherPub, name: `Other List ${S}` } })).id;
      // An editor (a contributor-only guru has no Brain note).
      await tx.ispyGuruPublication.create({ data: { guruId: ids.guru, publicationId: ids.otherPub, role: "editor" } });
      await tx.ispyGuruList.create({ data: { guruId: ids.guru, listId: ids.list } });
      const email = (key: string, data: Record<string, unknown>) =>
        tx.ispyEmail.create({ data: { dedupeKey: `pr-${suffix}-${key}`, subject: `Subject ${key} ${S}`, fromAddress: "sender@example.com", feed: "HEALTH", ...data } });
      // On the guru's list (old): counts. Names the guru, recent: counts. Names the guru, too old: does not. Unrelated: does not.
      await email("list", { publisherId: ids.other, publicationId: ids.otherPub, listId: ids.list, receivedAt: new Date(Date.now() - 200 * day) });
      await email("named", { publisherId: ids.other, receivedAt: new Date(Date.now() - 10 * day), gurus: [`RG ${S}`] });
      await email("old-named", { publisherId: ids.other, receivedAt: new Date(Date.now() - 200 * day), gurus: [`Records Guru ${S}`] });
      await email("other", { receivedAt: new Date(Date.now() - day), gurus: ["Someone Else"] });
    });
    const promo = await t.promo.create({ data: { organizationId: org.id, brandId: brand.id, title: `Records promo ${S}`, publisherRefId: ids.other, publicationRefId: ids.otherPub } });
    await t.promoGuru.create({ data: { organizationId: org.id, promoId: promo.id, guruId: ids.guru } });
    clearRegistryCache();
  });

  afterAll(async () => {
    await platformTx(async (tx) => {
      await tx.ispyEmail.deleteMany({ where: { dedupeKey: { startsWith: `pr-${suffix}-` } } });
      await tx.ispyGuru.deleteMany({ where: { id: ids.guru } });
      await tx.ispyPublisher.deleteMany({ where: { OR: [{ id: { in: [ids.old, ids.target, ids.other] } }, { name: { contains: S } }] } });
      await tx.mainBrainNote.deleteMany({ where: { key: { startsWith: "registry:" }, title: { contains: S } } });
      await tx.ispySetting.deleteMany({ where: { key: `org-unlinked:${ids.org}` } });
    });
    await rawPrisma().organization.deleteMany({ where: { id: ids.org } });
    await rawPrisma().plan.deleteMany({ where: { id: ids.plan } });
    await rawPrisma().user.deleteMany({ where: { id: ids.user } });
    clearRegistryCache();
  });

  it("lists every feed with counts of publications, gurus, emails and promos", async () => {
    const dir = await loadRecordDirectory();
    const other = dir.publishers.find((p) => p.id === ids.other)!;
    expect(other).toMatchObject({ feed: "HEALTH", codes: [`OL${S.slice(0, 4)}`], org: null });
    expect(other.counts).toMatchObject({ publications: 1, gurus: 1, emails: 3, promos: 1 });
    expect(dir.publications.find((p) => p.id === ids.otherPub)!.counts).toEqual({ gurus: 1, emails: 1, promos: 1 });
    // Directory guru count: the mail on their lists.
    expect(dir.gurus.find((g) => g.id === ids.guru)!.counts).toEqual({ publications: 1, emails: 1, promos: 1 });
  });

  it("profiles show recent emails and promos; the guru rule takes list mail plus recent mail naming them", async () => {
    const pub = await loadPublisherProfile(ids.other);
    expect(pub!.emails.count).toBe(3);
    expect(pub!.emails.recent.map((e) => e.subject)[0]).toBe(`Subject named ${S}`);
    expect(pub!.promos.count).toBe(1);
    expect(pub!.promos.recent[0]).toMatchObject({ title: `Records promo ${S}`, organization: { id: ids.org } });
    expect(pub!.gurus.map((g) => g.id)).toEqual([ids.guru]);
    const guru = await loadGuruProfile(ids.guru);
    expect(guru!.emails.count).toBe(2);
    expect(guru!.emails.recent.map((e) => e.subject).sort()).toEqual([`Subject list ${S}`, `Subject named ${S}`]);
    expect(guru!.promos.count).toBe(1);
    expect(guru!.publications.map((p) => p.id)).toEqual([ids.otherPub]);
  });

  it("Link to publisher: provisions brands and every Setup record, unlinks the previous publisher, is idempotent and audited", async () => {
    const first = await linkOrganizationToPublisher({ organizationId: ids.org, publisherId: ids.target, actorId: ids.user });
    expect(first).toMatchObject({ ok: true, publisherId: ids.target, unlinked: [ids.old], brands: 1, publications: { created: 2, linked: 0 } });
    const state = await platformTx(async (tx) => ({
      target: await tx.ispyPublisher.findUnique({ where: { id: ids.target }, select: { linkedOrganizationId: true, type: true } }),
      old: await tx.ispyPublisher.findUnique({ where: { id: ids.old }, select: { linkedOrganizationId: true } }),
      brands: await tx.ispyBrand.findMany({ where: { publisherId: ids.target, deletedAt: null }, select: { linkedBrandId: true } }),
      pubs: await tx.ispyPublication.findMany({ where: { publisherId: ids.target, deletedAt: null }, select: { linkedCalendarPublicationId: true } }),
      audits: await tx.platformAuditLog.count({ where: { action: "organization.publisher_linked", targetType: "organization", targetId: ids.org } }),
    }));
    expect(state.target).toEqual({ linkedOrganizationId: ids.org, type: "INTERNAL" });
    expect(state.old!.linkedOrganizationId).toBeNull();
    expect(state.brands.map((b) => b.linkedBrandId)).toEqual([ids.brand]);
    expect(state.pubs.map((p) => p.linkedCalendarPublicationId).sort()).toEqual([ids.cal1, ids.cal2].sort());
    expect(state.audits).toBe(1);
    const orgAudits = await tenantDb(ids.org).auditLog.count({ where: { action: "organization.publisher_linked", targetType: "organization" } });
    expect(orgAudits).toBe(1);

    const again = await linkOrganizationToPublisher({ organizationId: ids.org, publisherId: ids.target, actorId: ids.user });
    expect(again).toMatchObject({ ok: true, unlinked: [], publications: { created: 0, linked: 2, moved: 0 } });
    expect(await platformTx((tx) => tx.ispyPublication.count({ where: { publisherId: ids.target, deletedAt: null } }))).toBe(2);

    // Switching publishers moves its Setup publications across, and back.
    const taken = await linkOrganizationToPublisher({ organizationId: ids.org, publisherId: ids.other, actorId: ids.user });
    expect(taken.ok).toBe(true);
    const back = await linkOrganizationToPublisher({ organizationId: ids.org, publisherId: ids.target, actorId: ids.user });
    // Linking "other" gave its own unrecorded publication a Setup record of this organization (linking brings a
    // publisher's publications into Publication Setup), so switching back moves three records.
    expect(back).toMatchObject({ ok: true, publications: { moved: 3 } });
    // A promo of one of its publications whose publisher is wrong (a run cut short, a manual edit) is put right on the
    // next run, and a further run changes nothing.
    const targetPub = await platformTx((tx) => tx.ispyPublication.findFirstOrThrow({ where: { linkedCalendarPublicationId: ids.cal1 }, select: { id: true } }));
    const stray = await tenantDb(ids.org).promo.create({ data: { organizationId: ids.org, brandId: ids.brand, title: `Stray promo ${S}`, publisherRefId: ids.other, publicationRefId: targetPub.id } });
    expect(await linkOrganizationToPublisher({ organizationId: ids.org, publisherId: ids.target, actorId: ids.user })).toMatchObject({ ok: true, promosMoved: 1 });
    expect((await platformTx((tx) => tx.promo.findUniqueOrThrow({ where: { id: stray.id }, select: { publisherRefId: true } }))).publisherRefId).toBe(ids.target);
    expect(await linkOrganizationToPublisher({ organizationId: ids.org, publisherId: ids.target, actorId: ids.user })).toMatchObject({ ok: true, promosMoved: 0 });
    const view = await loadOrganizationPublisherLink(ids.org);
    expect(view.publisher?.id).toBe(ids.target);
    expect(view.counts).toMatchObject({ brands: 1, registryBrands: 1, setupRecords: 3, setupInRegistry: 3 });
    const profile = await loadPublisherProfile(ids.target);
    expect(profile!.organization).toMatchObject({ id: ids.org, setupRecords: 3 });
  });

  it("profile edits write to the owner tables (registry and Publication Setup), audited", async () => {
    const pubId = (await platformTx((tx) => tx.ispyPublication.findFirstOrThrow({ where: { linkedCalendarPublicationId: ids.cal1 }, select: { id: true } }))).id;
    const setup = await editPublicationSetup(ids.user, pubId, { tagline: "New tagline", description: "What it is.", "offers.sent": "1", "offers.0.label": "Annual", "offers.0.price": "$49", "offers.0.term": "per year" });
    expect(setup).toMatchObject({ ok: true });
    const cal = await tenantDb(ids.org).calendarPublication.findUniqueOrThrow({ where: { id: ids.cal1 }, select: { organizationId: true, tagline: true, description: true, offers: true, name: true } });
    expect(cal).toMatchObject({ tagline: "New tagline", description: "What it is.", name: `Records Daily ${S}`, offers: [{ label: "Annual", price: "$49", term: "per year" }] });
    const profile = await loadPublicationProfile(pubId);
    expect(profile!.setup).toMatchObject({ tagline: "New tagline", offers: [{ label: "Annual", price: "$49", term: "per year" }] });

    const renamed = await editPublicationIdentity(ids.user, pubId, { name: `Records Daily Pro ${S}`, code: `R1${S.slice(0, 4)}`, funnel: "back_end", aliases: "" });
    expect(renamed).toMatchObject({ ok: true });
    const row = await platformTx((tx) => tx.ispyPublication.findUniqueOrThrow({ where: { id: pubId }, select: { name: true, aliases: true, funnel: true } }));
    expect(row).toEqual({ name: `Records Daily Pro ${S}`, aliases: [`Records Daily ${S}`], funnel: "back_end" });
    // The Setup record's name follows (the registry owns it).
    expect((await tenantDb(ids.org).calendarPublication.findUniqueOrThrow({ where: { id: ids.cal1 }, select: { organizationId: true, name: true } })).name).toBe(`Records Daily Pro ${S}`);

    expect(await editPublisher(ids.user, ids.target, { name: `Target House ${S}`, type: "INTERNAL", domains: "Target.example, target.example", notes: "" })).toMatchObject({ ok: true });
    expect((await platformTx((tx) => tx.ispyPublisher.findUniqueOrThrow({ where: { id: ids.target }, select: { domains: true } }))).domains).toEqual(["target.example"]);
    const audits = await platformTx((tx) => tx.platformAuditLog.findMany({ where: { targetId: { in: [pubId, ids.target, ids.cal1] }, actorId: ids.user }, select: { action: true } }));
    expect(audits.map((a) => a.action)).toEqual(expect.arrayContaining(["ispy.publication.updated", "pubsetup.publication.updated", "ispy.publisher.updated"]));
    expect(await tenantDb(ids.org).auditLog.count({ where: { action: "ispy.publication.updated", targetId: pubId } })).toBe(1);
  });

  it("keeps one Brain note per record, keyed by id: created, updated on edit, never overwriting a staff edit", async () => {
    const pubId = (await platformTx((tx) => tx.ispyPublication.findFirstOrThrow({ where: { linkedCalendarPublicationId: ids.cal2 }, select: { id: true } }))).id;
    const key = recordNoteKey("publication", pubId);
    expect(key).toBe(`registry:publication:${pubId}`);
    expect(await syncRecordNote("publication", pubId)).toBe("created");
    expect(await syncRecordNote("publication", pubId)).toBe("unchanged");
    const note = await platformTx((tx) => tx.mainBrainNote.findUniqueOrThrow({ where: { key }, select: { id: true, title: true, body: true, originSourceRef: true } }));
    expect(note.title).toBe(`Publication: Records Weekly ${S} (R2${S.slice(0, 4)})`);
    expect(note.originSourceRef).toBe(key);
    expect(note.body).toContain(`registry:publisher:${ids.target}`);
    expect(note.body).not.toContain("@");

    await editPublicationIdentity(ids.user, pubId, { name: `Records Weekly Plus ${S}`, code: `R2${S.slice(0, 4)}`, funnel: "front_end", aliases: "" });
    const related = await syncRelatedNotes("publication", pubId);
    expect(related.updated).toBeGreaterThanOrEqual(1);
    expect(related.created).toBeGreaterThanOrEqual(1); // its publisher's and brand's notes
    const updated = await platformTx((tx) => tx.mainBrainNote.findUniqueOrThrow({ where: { key }, select: { title: true, body: true } }));
    expect(updated.title).toBe(`Publication: Records Weekly Plus ${S} (R2${S.slice(0, 4)})`);
    expect(updated.body).toContain("Front-end");
    // A note staff deleted in the Master Brain stays deleted.
    const pubNoteKey = recordNoteKey("publisher", ids.target);
    await platformTx((tx) => tx.mainBrainNote.update({ where: { key: pubNoteKey }, data: { deletedAt: new Date() } }));
    expect(await syncRecordNote("publisher", ids.target)).toBe("skipped_deleted");
    expect((await platformTx((tx) => tx.mainBrainNote.findUniqueOrThrow({ where: { key: pubNoteKey }, select: { deletedAt: true } }))).deletedAt).not.toBeNull();
    await platformTx((tx) => tx.mainBrainNote.update({ where: { key: pubNoteKey }, data: { deletedAt: null } }));
    const publisherNote = await platformTx((tx) => tx.mainBrainNote.findUniqueOrThrow({ where: { key: recordNoteKey("publisher", ids.target) }, select: { body: true } }));
    expect(publisherNote.body).toContain(`Records Weekly Plus ${S}`);

    // Staff edited it in the Master Brain: the sync leaves it alone.
    await platformTx((tx) => tx.mainBrainNote.update({ where: { key }, data: { body: "Staff wrote this.", editedAt: new Date() } }));
    await editPublicationIdentity(ids.user, pubId, { name: `Records Weekly Max ${S}`, code: `R2${S.slice(0, 4)}`, funnel: "front_end", aliases: "" });
    expect(await syncRecordNote("publication", pubId)).toBe("skipped_edited");
    expect((await platformTx((tx) => tx.mainBrainNote.findUniqueOrThrow({ where: { key }, select: { body: true } }))).body).toBe("Staff wrote this.");

    // A brand note too, and the guru's.
    const brandId = (await loadPublicationProfile(pubId))!.brand!.id;
    expect(["created", "updated", "unchanged"]).toContain(await syncRecordNote("brand", brandId));
    // Two of its own plus the one brought in when the organization was briefly linked to "other" (test above).
    expect((await loadBrandProfile(brandId))!.publications.length).toBe(3);
    expect(await syncRecordNote("guru", ids.guru)).toBe("created");
  });

  it("unlinks, audited, and an unlink sticks: syncs and Setup saves neither re-link nor create a publisher", async () => {
    // An unlinked publisher with the organization's own name: automatic linking would pick it.
    const namesake = await platformTx((tx) => tx.ispyPublisher.create({ data: { name: `Records House ${S}`, type: "COMPETITOR" } }));
    const { unlinked } = await unlinkOrganizationPublisher({ organizationId: ids.org, actorId: ids.user });
    expect(unlinked).toEqual([ids.target]);
    expect((await loadOrganizationPublisherLink(ids.org)).publisher).toBeNull();
    expect(await platformTx((tx) => tx.platformAuditLog.count({ where: { action: "ispy.publisher.unlinked", targetId: ids.target } }))).toBeGreaterThanOrEqual(1);

    const t = tenantDb(ids.org);
    const cal3 = await t.calendarPublication.create({ data: { organizationId: ids.org, brandId: ids.brand, code: `R3${S.slice(0, 4)}`, name: `Records Monthly ${S}`, slug: `records-monthly-${suffix}` } });
    const stored = await t.calendarPublication.findUniqueOrThrow({ where: { id: ids.cal1 } });
    const saved = await savePublicationRecord({ organizationId: ids.org, brandId: ids.brand, actorId: ids.user }, formFrom(PUBLICATION_FIELDS, stored as unknown as Record<string, unknown>, { tagline: "Saved after unlink" }), ids.cal1);
    expect(saved.ok).toBe(true);
    await provisionFromPublicationSetup({ organizationId: ids.org, brandId: ids.brand, calendarPublicationId: cal3.id, name: cal3.name, niche: "finance" });
    await syncRecordsToPublications([ids.org]);
    const after = await platformTx(async (tx) => ({
      linked: await tx.ispyPublisher.count({ where: { linkedOrganizationId: ids.org } }),
      named: await tx.ispyPublisher.count({ where: { name: `Records House ${S}`, deletedAt: null } }),
      namesake: await tx.ispyPublisher.findUniqueOrThrow({ where: { id: namesake.id }, select: { linkedOrganizationId: true } }),
      cal3: await tx.ispyPublication.count({ where: { linkedCalendarPublicationId: cal3.id } }),
    }));
    expect(after).toEqual({ linked: 0, named: 1, namesake: { linkedOrganizationId: null }, cal3: 0 });

    // Linking again (here: a new publisher) lifts it, and is audited as a publisher creation.
    const made = await linkOrganizationToPublisher({ organizationId: ids.org, publisherId: "new", actorId: ids.user });
    expect(made).toMatchObject({ ok: true, createdPublisher: true });
    if (!made.ok) return;
    expect(await platformTx((tx) => tx.platformAuditLog.count({ where: { action: "ispy.publisher.created", targetId: made.publisherId } }))).toBe(1);
    expect(await platformTx((tx) => tx.ispySetting.count({ where: { key: `org-unlinked:${ids.org}` } }))).toBe(0);
    expect(await platformTx((tx) => tx.ispyPublication.count({ where: { linkedCalendarPublicationId: cal3.id, publisherId: made.publisherId } }))).toBe(1);
  });

  it("does not let a linked publisher become a group or an affiliate", async () => {
    const linked = await platformTx((tx) => tx.ispyPublisher.findFirstOrThrow({ where: { linkedOrganizationId: ids.org }, select: { id: true, name: true } }));
    expect(await editPublisher(ids.user, linked.id, { name: linked.name, type: "GROUP", domains: "", notes: "" })).toMatchObject({ ok: false });
    expect(await editPublisher(ids.user, linked.id, { name: linked.name, type: "AFFILIATE", domains: "", notes: "" })).toMatchObject({ ok: false });
  });
});
