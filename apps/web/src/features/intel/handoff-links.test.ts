import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { platformTx, rawPrisma, tenantDb } from "@pubcommand/db";

/**
 * Promos made by a hand-off (Intel email → Promo Analyzer, iSpy Send to Analyzer) link to the Publications registry by
 * id, never by text (AGENTS.md "One record per real thing"): the known publisher, the registry publication of the
 * email's Publication Setup record, and the extraction's experts only by exact name or alias among that publisher's
 * gurus. A changed publisher moves the promo's links (set by staff), not its text. Creates its own organization and
 * registry (no seed data). The AI is never called (the analysis is only started by `start`, not run here).
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";
vi.mock("next/server", () => ({ after: () => undefined }));

const { sendToPromoAnalyzer } = await import("./server");
const { clearRegistryCache, handoffPromoLinkData, linkPromoRegistry, relinkHandoffPromo } = await import("../promo-model/registry-links");

const sfx = randomBytes(4).toString("hex");
const db = rawPrisma();
const ids = { plan: "", org: "", brand: "", cal: "", house: "", rival: "", letter: "", rivalLetter: "", editor: "", rivalGuru: "", otherHouseGuru: "" };
const BODY = `Dear Reader, the forgotten energy stock ${sfx} is about to soar. ${"Here is why it matters now. ".repeat(10)}`;

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
  const plan = await db.plan.create({ data: { key: `hl-${sfx}`, name: "Hand-off links test", seatLimit: 5, monthlyPriceCents: 0 } });
  const org = await db.organization.create({ data: { name: `HL ${sfx}`, slug: `hl-${sfx}`, planId: plan.id, seatLimit: 5 } });
  const brand = await db.brand.create({ data: { organizationId: org.id, name: "HL Brand", slug: `hl-${sfx}`, niche: "finance" } });
  const cal = await db.calendarPublication.create({ data: { organizationId: org.id, brandId: brand.id, code: `H${sfx.slice(0, 4).toUpperCase()}`, name: `HL Setup ${sfx}`, slug: `hl-setup-${sfx}` } });
  Object.assign(ids, { plan: plan.id, org: org.id, brand: brand.id, cal: cal.id });
  await platformTx(async (tx) => {
    const house = await tx.ispyPublisher.create({ data: { name: `HL House ${sfx}`, type: "INTERNAL", linkedOrganizationId: org.id } });
    const rival = await tx.ispyPublisher.create({ data: { name: `HL Rival ${sfx}`, type: "COMPETITOR" } });
    const letter = await tx.ispyPublication.create({ data: { publisherId: house.id, name: `HL Letter ${sfx}`, linkedCalendarPublicationId: cal.id } });
    const rivalLetter = await tx.ispyPublication.create({ data: { publisherId: rival.id, name: `HL Rival Letter ${sfx}` } });
    const editor = await tx.ispyGuru.create({ data: { name: `Jane Editor ${sfx}`, aliases: [`J. Editor ${sfx}`], publisherId: house.id } });
    const otherHouseGuru = await tx.ispyGuru.create({ data: { name: `Second Analyst ${sfx}`, publisherId: house.id } });
    // The same name at the rival: only the house's own guru may link from house text.
    const rivalGuru = await tx.ispyGuru.create({ data: { name: `Rival Pundit ${sfx}`, publisherId: rival.id } });
    await tx.$executeRaw`INSERT INTO ispy_guru_publications (guru_id, publication_id, role) VALUES (${editor.id}::uuid, ${letter.id}::uuid, 'editor')`;
    Object.assign(ids, { house: house.id, rival: rival.id, letter: letter.id, rivalLetter: rivalLetter.id, editor: editor.id, rivalGuru: rivalGuru.id, otherHouseGuru: otherHouseGuru.id });
  });
  clearRegistryCache();
});

afterAll(async () => {
  await platformTx(async (tx) => {
    await tx.ispyGuru.deleteMany({ where: { id: { in: [ids.editor, ids.rivalGuru, ids.otherHouseGuru] } } });
    await tx.ispyPublisher.deleteMany({ where: { id: { in: [ids.house, ids.rival] } } });
  });
  clearRegistryCache();
  await db.organization.deleteMany({ where: { id: ids.org } });
  await db.plan.deleteMany({ where: { id: ids.plan } });
});

const promoOf = async (id: string) => (await tenantDb(ids.org).promo.findFirst({ where: { id }, include: { guruLinks: true } }))!;
const openGuruReviews = async (promoId: string) =>
  (await platformTx((tx) => tx.registryLinkReview.findMany({ where: { promoId, entityType: "guru", status: "open" }, select: { rawText: true } }))).map((r) => r.rawText).sort();
const sendEmail = async (key: string, experts: string[]) => {
  const email = await tenantDb(ids.org).intelEmail.create({
    data: {
      organizationId: ids.org, brandId: ids.brand, source: "paste", dedupeKey: `hl-${key}-${sfx}`, subject: `Stock ${key}`, fromAddress: "news@house.example",
      receivedAt: new Date("2026-11-21T12:00:00Z"), textBody: BODY, ispyPublisherId: ids.house, assignedPublicationId: ids.cal,
      extraction: { type: "PROMO", experts, product: "Some Product" },
    },
  });
  const sent = await sendToPromoAnalyzer({ organizationId: ids.org, brand: { id: ids.brand, name: "HL Brand" }, emailId: email.id, actorId: null as unknown as string, promoName: `HL promo ${key}` });
  if ("error" in sent) throw new Error(sent.error);
  return sent.promoId;
};

describe("Intel email → Promo Analyzer", () => {
  let promoId = "";

  it("links the publisher, the Publication Setup record's registry publication and the matching gurus; writes no text", async () => {
    const email = await tenantDb(ids.org).intelEmail.create({
      data: {
        organizationId: ids.org, brandId: ids.brand, source: "paste", dedupeKey: `hl-${sfx}`, subject: "The stock to own", fromAddress: "news@house.example",
        receivedAt: new Date("2026-11-20T12:00:00Z"), textBody: BODY,
        ispyPublisherId: ids.house, publisherName: `HL House ${sfx}`, assignedPublicationId: ids.cal, assignedPublicationName: `HL Setup ${sfx}`, assignedPublicationCode: "HLX",
        // An alias of the house's editor, a rival's guru and a stranger: only the house's own guru links.
        extraction: { type: "PROMO", experts: [`J. Editor ${sfx}`, `Rival Pundit ${sfx}`, "Nobody Known"], product: "Some Product" },
      },
    });
    const sent = await sendToPromoAnalyzer({ organizationId: ids.org, brand: { id: ids.brand, name: "HL Brand" }, emailId: email.id, actorId: null as unknown as string, creativeCode: `HLCODE${sfx}` });
    if ("error" in sent) throw new Error(sent.error);
    promoId = sent.promoId;
    const promo = await promoOf(promoId);
    // Named by its creative code, never the subject line.
    expect(promo.title).toBe(`HLCODE${sfx}`);
    // Its creative code is a code record, so Reporting's ◆ links the promo.
    expect(await tenantDb(ids.org).promoCode.findMany({ where: { promoId }, select: { kind: true, codeKey: true } })).toEqual([{ kind: "creative", codeKey: `HLCODE${sfx}`.toUpperCase().replace(/[^A-Z0-9]/g, "") }]);
    expect(promo).toMatchObject({ publisherRefId: ids.house, publicationRefId: ids.letter, registryLinkSource: "auto", publisher: null, product: null, gurus: [] });
    expect(promo.guruLinks.map((g) => [g.guruId, g.source])).toEqual([[ids.editor, "auto"]]);
    // The named experts that matched no house guru wait in the review list (no registry record is made).
    expect(await openGuruReviews(promoId)).toEqual(["Nobody Known", `Rival Pundit ${sfx}`].sort());
    const audit = await tenantDb(ids.org).auditLog.findFirst({ where: { action: "promo.created", targetId: promoId } });
    expect(audit).toMatchObject({ targetType: "promo" });
  });

  it("a changed publisher moves the promo's links (set by staff), dropping the old publisher's gurus and writing no text", async () => {
    const links = await relinkHandoffPromo(promoId, { publisherId: ids.rival, calendarPublicationId: null }, null);
    expect(links).toMatchObject({ publisherId: ids.rival, publicationId: null });
    const promo = await promoOf(promoId);
    expect(promo).toMatchObject({ publisherRefId: ids.rival, publicationRefId: null, registryLinkSource: "staff", publisher: null, product: null });
    // Jane Editor belongs to the old publisher, so she does not follow the promo to the rival.
    expect(promo.guruLinks.map((g) => g.guruId)).not.toContain(ids.editor);
  });
});

describe("a hand-off's promo name", () => {
  it("is never the subject line: with no creative code and no name (or the subject as the name) no promo is made", async () => {
    const email = await tenantDb(ids.org).intelEmail.create({
      data: {
        organizationId: ids.org, brandId: ids.brand, source: "paste", dedupeKey: `hl-name-${sfx}`, subject: "THE STOCK TO OWN NOW", fromAddress: "news@house.example",
        receivedAt: new Date("2026-11-22T12:00:00Z"), textBody: BODY, ispyPublisherId: ids.house,
      },
    });
    const send = (extra: { creativeCode?: string; promoName?: string }) =>
      sendToPromoAnalyzer({ organizationId: ids.org, brand: { id: ids.brand, name: "HL Brand" }, emailId: email.id, actorId: null as unknown as string, ...extra });
    expect(await send({})).toMatchObject({ needsName: true, error: expect.stringContaining("Name this promo") });
    expect(await send({ promoName: "  the stock to own   now " })).toMatchObject({ needsName: true });
    const named = await send({ promoName: `Energy Blackout ${sfx}` });
    if ("error" in named) throw new Error(named.error);
    expect((await promoOf(named.promoId)).title).toBe(`Energy Blackout ${sfx}`);
    expect((await promoOf(named.promoId)).source).toBe(`intel-email:${email.id}`);
  });
});

describe("hand-off experts that match no guru", () => {
  it("named experts that all miss link no guru (never the publication's default editor) and open reviews", async () => {
    const promoId = await sendEmail("miss", ["Someone Else", `Rival Pundit ${sfx}`]);
    const promo = await promoOf(promoId);
    expect(promo).toMatchObject({ publisherRefId: ids.house, publicationRefId: ids.letter });
    expect(promo.guruLinks).toEqual([]);
    expect(await openGuruReviews(promoId)).toEqual([`Rival Pundit ${sfx}`, "Someone Else"].sort());
  });

  it("with no expert named, the publication's editor comes in; a matching detected expert later replaces it, staff links stay", async () => {
    const promoId = await sendEmail("none", []);
    expect((await promoOf(promoId)).guruLinks.map((g) => [g.guruId, g.source])).toEqual([[ids.editor, "auto"]]);
    expect(await openGuruReviews(promoId)).toEqual([]);

    // The analysis detects another house guru: the automatic editor link is replaced.
    await linkPromoRegistry(promoId, { experts: [`Second Analyst ${sfx}`] });
    expect((await promoOf(promoId)).guruLinks.map((g) => [g.guruId, g.source])).toEqual([[ids.otherHouseGuru, "auto"]]);

    // A guru a person linked is never removed; only the automatic link moves.
    await platformTx((tx) => tx.promoGuru.create({ data: { organizationId: ids.org, promoId, guruId: ids.rivalGuru, source: "staff" } }));
    await linkPromoRegistry(promoId, { experts: [`Jane Editor ${sfx}`] });
    const links = (await promoOf(promoId)).guruLinks.map((g) => `${g.guruId}:${g.source}`).sort();
    expect(links).toEqual([`${ids.editor}:auto`, `${ids.rivalGuru}:staff`].sort());
    // A detected name that matches nothing changes no link.
    await linkPromoRegistry(promoId, { experts: ["Nobody At All"] });
    expect((await promoOf(promoId)).guruLinks.map((g) => `${g.guruId}:${g.source}`).sort()).toEqual(links);
  });
});

describe("handoffPromoLinkData (iSpy Send to Analyzer)", () => {
  it("passes known registry ids through and links experts only among that publisher's gurus", async () => {
    const { data, guruReviews } = await handoffPromoLinkData(ids.org, { publisherId: ids.rival, publicationId: ids.rivalLetter, experts: [`Rival Pundit ${sfx}`, `Jane Editor ${sfx}`] });
    expect(guruReviews.map((r) => r.name)).toEqual([`Jane Editor ${sfx}`]);
    expect(data).toMatchObject({ publisherRefId: ids.rival, publicationRefId: ids.rivalLetter, registryLinkSource: "auto" });
    expect(data.guruLinks?.create.map((g) => g.guruId)).toEqual([ids.rivalGuru]);
  });

  it("drops a publication under another publisher, and links nothing from unknown ids", async () => {
    const { data: mixed } = await handoffPromoLinkData(ids.org, { publisherId: ids.rival, publicationId: ids.letter, experts: [] });
    expect(mixed).toMatchObject({ publisherRefId: ids.rival, publicationRefId: null });
    const none = await handoffPromoLinkData(ids.org, { publisherId: "00000000-0000-4000-8000-000000000000", experts: [`Jane Editor ${sfx}`] });
    expect(none.data).toEqual({ publisherRefId: null, publicationRefId: null, registryLinkSource: null });
    // With no publisher nothing links: the named expert goes to review.
    expect(none.guruReviews.map((r) => r.name)).toEqual([`Jane Editor ${sfx}`]);
  });
});
