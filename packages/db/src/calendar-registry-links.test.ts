import { randomBytes } from "node:crypto";
import { execSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";

const databaseUrl = process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";
process.env.DATABASE_URL = databaseUrl;

/**
 * Migration 20261206110000_calendar_registry_links: calendar event hosts and issue writers link the organization's own
 * registry gurus by id. Seeds events and issues with the old text, runs the backfill (the function the migration
 * calls) and checks the links; unmatched and ambiguous names stay as text; a second run changes nothing. Creates its
 * own organizations and registry (no seed data); results are sorted before comparing.
 */
describe("calendar registry links backfill", () => {
  const db = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  const sfx = randomBytes(4).toString("hex");
  const ids: Record<string, string> = {};

  const backfill = async () => (await db.$queryRaw<{ n: number }[]>`SELECT public.calendar_registry_link_records() AS n`)[0]!.n;
  const withBypass = <T>(fn: (tx: Omit<PrismaClient, "$connect" | "$disconnect" | "$on" | "$transaction" | "$extends">) => Promise<T>) =>
    db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.bypass_rls', 'on', true)`;
      return fn(tx);
    });
  const event = (id: string) => withBypass((tx) => tx.calendarEvent.findUniqueOrThrow({ where: { id }, select: { hosts: true } }));
  const eventGurus = (id: string) =>
    withBypass(async (tx) => (await tx.calendarEventGuru.findMany({ where: { eventId: id }, select: { guruId: true, sortOrder: true } })).sort((a, b) => a.sortOrder - b.sortOrder));
  const issue = (id: string) => withBypass((tx) => tx.calendarIssue.findUniqueOrThrow({ where: { id }, select: { guruId: true, writer: true } }));

  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("..", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    await withBypass(async (tx) => {
      ids.plan = (await tx.plan.create({ data: { key: `crl-${sfx}`, name: "CRL", seatLimit: 5, monthlyPriceCents: 0 } })).id;
      ids.org = (await tx.organization.create({ data: { name: `CRL ${sfx}`, slug: `crl-${sfx}`, planId: ids.plan, seatLimit: 5 } })).id;
      ids.other = (await tx.organization.create({ data: { name: `CRL other ${sfx}`, slug: `crlo-${sfx}`, planId: ids.plan, seatLimit: 5 } })).id;
      ids.brand = (await tx.brand.create({ data: { organizationId: ids.org, name: "B", slug: `crlb-${sfx}`, niche: "finance" } })).id;
      ids.otherBrand = (await tx.brand.create({ data: { organizationId: ids.other, name: "O", slug: `crlob-${sfx}`, niche: "finance" } })).id;

      // The organization's publisher and one of its publications; another organization's publisher; an unlinked one.
      ids.publisher = (await tx.ispyPublisher.create({ data: { name: `CRL House ${sfx}`, type: "INTERNAL", linkedOrganizationId: ids.org } })).id;
      ids.otherPublisher = (await tx.ispyPublisher.create({ data: { name: `CRL Other ${sfx}`, type: "INTERNAL", linkedOrganizationId: ids.other } })).id;
      ids.loose = (await tx.ispyPublisher.create({ data: { name: `CRL Loose ${sfx}`, type: "COMPETITOR" } })).id;
      ids.pub = (await tx.ispyPublication.create({ data: { publisherId: ids.publisher, name: `CRL Letter ${sfx}`, code: `CR${sfx.slice(0, 4).toUpperCase()}` } })).id;

      const guru = async (name: string, data: Record<string, unknown> = {}) => (await tx.ispyGuru.create({ data: { name: `${name} ${sfx}`, ...data } })).id;
      ids.nate = await guru("Nate Bear", { publisherId: ids.publisher, aliases: [`Nathan Bear ${sfx}`] });
      // On one of the organization's publications, with no publisher of its own.
      ids.ann = await guru("Ann Editor");
      await tx.ispyGuruPublication.create({ data: { guruId: ids.ann, publicationId: ids.pub, role: "editor" } });
      // Two gurus of the organization share an alias: a name using it is ambiguous.
      ids.sam1 = await guru("Sam Lee", { publisherId: ids.publisher, aliases: [`S Lee ${sfx}`] });
      ids.sam2 = await guru("Samuel Lee", { publisherId: ids.publisher, aliases: [`S Lee ${sfx}`] });
      // Not the organization's: another organization's guru, an unlinked publisher's, an ignored one.
      ids.otherGuru = await guru("Other Org Guru", { publisherId: ids.otherPublisher });
      ids.looseGuru = await guru("Loose Guru", { publisherId: ids.loose });
      ids.ignored = await guru("Ignored Guru", { publisherId: ids.publisher, isIgnored: true });

      const e = async (name: string, hosts: string[], org = ids.org!, brand = ids.brand!) => (await tx.calendarEvent.create({ data: { organizationId: org, brandId: brand, name, hosts } })).id;
      ids.eLinked = await e("Linked", [`nate bear ${sfx}`, "Guest Speaker", `NATHAN  BEAR ${sfx}`, `Ann Editor ${sfx}.`]);
      ids.eAmbiguous = await e("Ambiguous", [`S Lee ${sfx}`, `Ignored Guru ${sfx}`]);
      ids.eForeign = await e("Foreign", [`Other Org Guru ${sfx}`, `Loose Guru ${sfx}`]);
      ids.eOtherOrg = await e("Other org", [`Other Org Guru ${sfx}`], ids.other, ids.otherBrand);

      const i = async (title: string, writer: string | null, data: Record<string, unknown> = {}) =>
        (await tx.calendarIssue.create({ data: { organizationId: ids.org!, brandId: ids.brand!, title, publicationCode: "CRL", writer, ...data } })).id;
      ids.iLinked = await i("Linked", ` Ann Editor ${sfx} `);
      ids.iStaff = await i("Staff writer", "Pat Copywriter");
      ids.iAmbiguous = await i("Ambiguous", `s lee ${sfx}`);
      ids.iAlready = await i("Already linked", `Nate Bear ${sfx}`, { guruId: ids.ann });
    });
  });

  afterAll(async () => {
    await withBypass(async (tx) => {
      await tx.organization.deleteMany({ where: { id: { in: [ids.org, ids.other].filter((x): x is string => Boolean(x)) } } });
      await tx.ispyGuru.deleteMany({ where: { name: { endsWith: ` ${sfx}` } } });
      await tx.ispyPublication.deleteMany({ where: { id: ids.pub } });
      await tx.ispyPublisher.deleteMany({ where: { id: { in: [ids.publisher, ids.otherPublisher, ids.loose].filter((x): x is string => Boolean(x)) } } });
      await tx.plan.deleteMany({ where: { id: ids.plan } });
    });
    await db.$disconnect();
  });

  it("links names that are exactly one of the organization's gurus (name or alias), in order, and drops them from hosts", async () => {
    await backfill();
    expect(await eventGurus(ids.eLinked!)).toEqual([
      { guruId: ids.nate, sortOrder: 0 },
      { guruId: ids.ann, sortOrder: 3 },
    ]);
    expect((await event(ids.eLinked!)).hosts).toEqual(["Guest Speaker"]);
  });

  it("leaves ambiguous names, ignored gurus and other organizations' gurus as text", async () => {
    expect(await eventGurus(ids.eAmbiguous!)).toEqual([]);
    expect((await event(ids.eAmbiguous!)).hosts).toEqual([`S Lee ${sfx}`, `Ignored Guru ${sfx}`]);
    expect(await eventGurus(ids.eForeign!)).toEqual([]);
    expect((await event(ids.eForeign!)).hosts.slice().sort()).toEqual([`Loose Guru ${sfx}`, `Other Org Guru ${sfx}`].sort());
    // The other organization's own guru is its own: linked there.
    expect(await eventGurus(ids.eOtherOrg!)).toEqual([{ guruId: ids.otherGuru, sortOrder: 0 }]);
  });

  it("links an issue's writer to its guru and clears the writer; keeps staff, ambiguous and already-linked writers", async () => {
    expect(await issue(ids.iLinked!)).toEqual({ guruId: ids.ann, writer: null });
    expect(await issue(ids.iStaff!)).toEqual({ guruId: null, writer: "Pat Copywriter" });
    expect(await issue(ids.iAmbiguous!)).toEqual({ guruId: null, writer: `s lee ${sfx}` });
    expect(await issue(ids.iAlready!)).toEqual({ guruId: ids.ann, writer: `Nate Bear ${sfx}` });
  });

  it("changes nothing on a second run", async () => {
    const before = await Promise.all([eventGurus(ids.eLinked!), event(ids.eLinked!), issue(ids.iLinked!), issue(ids.iStaff!)]);
    await backfill();
    expect(await Promise.all([eventGurus(ids.eLinked!), event(ids.eLinked!), issue(ids.iLinked!), issue(ids.iStaff!)])).toEqual(before);
  });

  it("ties a guru link to its event's organization", async () => {
    await expect(
      withBypass((tx) => tx.calendarEventGuru.create({ data: { eventId: ids.eAmbiguous!, organizationId: ids.other!, guruId: ids.nate! } })),
    ).rejects.toThrow();
  });
});
