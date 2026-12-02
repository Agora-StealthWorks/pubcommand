import { randomBytes } from "node:crypto";
import { execSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformTx, rawPrisma, tenantDb } from "@pubcommand/db";
import { promoBrainNote } from "../../../../../modules/editorial/brain";
import { KEEP_LEGACY_PUBLICATION, pickPromoLinks, planLaunchEvent, resolvePromoLinks } from "../../../../../modules/editorial/promos";
import { registryPublicationForSetup } from "../promo-model/registry-links";
import { findPromo, getPromoPickerOptions, listPromos, setPromoEditors } from "./promos";

const pub = (id: string, code: string, name = code) => ({ id, code, name });

describe("calendar promo links (pure)", () => {
  const picks = { publications: [pub("p1", "PSU", "Penny Stock Update")], editors: [{ id: "e1", name: "Nate Bear" }, { id: "e2", name: "Ann Editor" }] };

  it("accepts only picker ids (or the promo's own) and writes the record's code as the cache", () => {
    const out = pickPromoLinks({ publication: "p1", editorIds: ["e2", "nope", "e1", "e2"], keepLegacyGurus: ["Typed Name"] }, picks, null);
    expect(out).toEqual({ calendarPublicationId: "p1", product: "PSU", publicationName: "Penny Stock Update", editorIds: ["e2", "e1"], editorNames: ["Ann Editor", "Nate Bear"], legacyGurus: [] });
    expect(pickPromoLinks({ publication: "someone-elses", editorIds: [], keepLegacyGurus: [] }, picks, null).calendarPublicationId).toBeNull();
    // An archived record the promo already links stays selectable.
    const current = { publication: pub("old", "OLD"), product: "OLD", editors: [{ id: "eOld", name: "Retired Editor" }], legacyGurus: [] };
    expect(pickPromoLinks({ publication: "old", editorIds: ["eOld"], keepLegacyGurus: [] }, picks, current)).toMatchObject({ calendarPublicationId: "old", product: "OLD", editorIds: ["eOld"] });
  });

  it("keeps legacy text only when the promo already had it and it is kept", () => {
    const current = { publication: null, product: "ZZZ", editors: [], legacyGurus: ["Typed Name"] };
    expect(pickPromoLinks({ publication: KEEP_LEGACY_PUBLICATION, editorIds: [], keepLegacyGurus: ["Typed Name", "Injected"] }, picks, current)).toMatchObject({ calendarPublicationId: null, product: "ZZZ", legacyGurus: ["Typed Name"] });
    expect(pickPromoLinks({ publication: "", editorIds: [], keepLegacyGurus: [] }, picks, current)).toMatchObject({ product: null, legacyGurus: [] });
  });

  it("reads code and names through the links, with the legacy text after them", () => {
    const r = resolvePromoLinks({ product: "stale", gurus: ["Typed Name"], publication: pub("p1", "PSU2", "Renamed"), editorLinks: [{ sortOrder: 1, editor: { id: "e1", name: "Nate" } }, { sortOrder: 0, editor: { id: "e2", name: "Ann" } }] });
    expect(r).toMatchObject({ product: "PSU2", publicationName: "Renamed", gurus: ["Ann", "Nate", "Typed Name"], legacyGurus: ["Typed Name"] });
    expect(resolvePromoLinks({ product: " ZZZ ", gurus: [], publication: null, editorLinks: [] })).toMatchObject({ product: "ZZZ", publicationLinked: false, gurus: [] });
  });
});

describe("calendar promo links (database)", () => {
  const db = rawPrisma();
  const suffix = randomBytes(4).toString("hex");
  const ids = { org: "", plan: "", brand: "", pub: "", nate: "", ann: "", promo: "" };

  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    const plan = await db.plan.create({ data: { key: `cpl-${suffix}`, name: "Promo links test", seatLimit: 5, monthlyPriceCents: 0 } });
    const org = await db.organization.create({ data: { name: `Promo links ${suffix}`, slug: `cpl-${suffix}`, planId: plan.id, seatLimit: 5 } });
    const t = tenantDb(org.id);
    const brand = await t.brand.create({ data: { organizationId: org.id, name: "Brand", slug: `b-${suffix}`, niche: "finance" } });
    const o = { organizationId: org.id, brandId: brand.id };
    const record = await t.calendarPublication.create({ data: { ...o, code: "PSU", name: "Penny Stock Update" } });
    const nate = await t.pubEditor.create({ data: { ...o, name: "Nate Bear", slug: `nate-${suffix}` } });
    const ann = await t.pubEditor.create({ data: { ...o, name: "Ann Editor", slug: `ann-${suffix}` } });
    Object.assign(ids, { org: org.id, plan: plan.id, brand: brand.id, pub: record.id, nate: nate.id, ann: ann.id });
  });

  afterAll(async () => {
    if (ids.org) await db.organization.deleteMany({ where: { id: ids.org } });
    if (ids.plan) await db.plan.deleteMany({ where: { id: ids.plan } });
  });

  it("saves the publication and editors by id and reads names from the records", async () => {
    const picks = await getPromoPickerOptions(ids.org, ids.brand);
    expect(picks.publications.map((p) => p.id)).toEqual([ids.pub]);
    const links = pickPromoLinks({ publication: ids.pub, editorIds: [ids.ann, ids.nate], keepLegacyGurus: [] }, picks, null);
    const t = tenantDb(ids.org);
    const promo = await t.calendarPromo.create({ data: { organizationId: ids.org, brandId: ids.brand, name: "Holiday push", stage: "Writing", calendarPublicationId: links.calendarPublicationId, product: links.product, gurus: links.legacyGurus } });
    ids.promo = promo.id;
    expect(await setPromoEditors(ids.org, promo.id, links.editorIds)).toBe(true);
    expect(await setPromoEditors(ids.org, promo.id, links.editorIds)).toBe(false);

    // The Publication Setup record is renamed and re-coded: the promo follows without a save.
    await t.calendarPublication.updateMany({ where: { id: ids.pub }, data: { code: "PSU2", name: "Penny Stock Pro" } });
    await t.pubEditor.updateMany({ where: { id: ids.nate }, data: { name: "Nathan Bear" } });
    const loaded = (await findPromo(ids.org, ids.brand, promo.id))!;
    expect(loaded).toMatchObject({ calendarPublicationId: ids.pub, product: "PSU2", publicationName: "Penny Stock Pro", gurus: ["Ann Editor", "Nathan Bear"], legacyGurus: [] });
    expect(loaded.editors.map((e) => e.id)).toEqual([ids.ann, ids.nate]);
    expect((await listPromos(ids.org, ids.brand)).find((p) => p.id === promo.id)?.product).toBe("PSU2");

    // The Brain note and the launch event read the same names.
    const note = promoBrainNote(loaded);
    expect(note.body).toContain("**Publication:** PSU2 · Penny Stock Pro");
    expect(note.body).toContain("**Editors:** Ann Editor, Nathan Bear");
    const plan = planLaunchEvent({ ...loaded, launchDate: "2026-12-10" }, null);
    expect(plan).toMatchObject({ action: "create", offer: "PSU2", hosts: ["Ann Editor", "Nathan Bear"] });
  });

  it("names the Publications registry publication of its Setup record in the Brain note", async () => {
    const loaded = (await findPromo(ids.org, ids.brand, ids.promo))!;
    expect(promoBrainNote(loaded).body).not.toContain("Publications registry");
    const publisher = await platformTx((tx) => tx.ispyPublisher.create({ data: { name: `CPL House ${suffix}`, type: "INTERNAL", linkedOrganizationId: ids.org } }));
    try {
      const registryPub = await platformTx((tx) => tx.ispyPublication.create({ data: { publisherId: publisher.id, name: `CPL Letter ${suffix}`, linkedCalendarPublicationId: ids.pub } }));
      const registryPublicationId = await registryPublicationForSetup(loaded.calendarPublicationId);
      expect(registryPublicationId).toBe(registryPub.id);
      expect(promoBrainNote({ ...loaded, registryPublicationId }).body).toContain(`- **Publications registry:** publication \`registry:publication:${registryPub.id}\``);
    } finally {
      await platformTx((tx) => tx.ispyPublisher.deleteMany({ where: { id: publisher.id } }));
    }
  });

  it("re-orders and removes editor links", async () => {
    expect(await setPromoEditors(ids.org, ids.promo, [ids.nate])).toBe(true);
    const loaded = (await findPromo(ids.org, ids.brand, ids.promo))!;
    expect(loaded.editors.map((e) => e.id)).toEqual([ids.nate]);
  });

  it("falls back to the legacy text when the promo has no link", async () => {
    const t = tenantDb(ids.org);
    const legacy = await t.calendarPromo.create({ data: { organizationId: ids.org, brandId: ids.brand, name: "Old promo", product: "ZZZ", gurus: ["Typed Name"] } });
    const loaded = (await findPromo(ids.org, ids.brand, legacy.id))!;
    expect(loaded).toMatchObject({ product: "ZZZ", publicationLinked: false, publicationName: null, gurus: ["Typed Name"], legacyGurus: ["Typed Name"], editors: [] });
  });
});
