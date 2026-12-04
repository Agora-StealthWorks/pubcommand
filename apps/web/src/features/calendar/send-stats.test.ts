import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformTx, rawPrisma, tenantDb } from "@pubcommand/db";
import { brandRegistryPublications, issueSendStats, loadBrandSends, matchedRange, statsForIssues } from "./send-stats";

/**
 * Calendar send stats from Reporting's mailing sends against the local database: a brand's registry publications
 * (linked to its Publication Setup record, or carrying the issue's pub code and tagged to the brand), sends matched to
 * issues by mail date + publication with the subject as the tie-breaker, the Reporting market rule, and another
 * publisher's same-code publication left out. Creates its own organization, registry rows and sends (far-future dates).
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const suffix = randomBytes(4).toString("hex");
const S = suffix.toUpperCase();
const DAY = "2098-03-02";
const ids = { org: "", plan: "", brand: "", calPub: "", publishers: [] as string[], linked: "", tagged: "", health: "", foreign: "", sends: [] as string[], issueA: "", issueB: "", issueMb: "", issueHl: "" };
const CODE = `W${S.slice(0, 5)}`;
const MB = `M${S.slice(0, 5)}`;
const HL = `H${S.slice(0, 5)}`;

describe("calendar send stats from Reporting", () => {
  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    const db = rawPrisma();
    const plan = await db.plan.create({ data: { key: `ss-${suffix}`, name: "Send stats test", seatLimit: 5, monthlyPriceCents: 0 } });
    const org = await db.organization.create({ data: { name: `SS ${suffix}`, slug: `ss-${suffix}`, planId: plan.id, seatLimit: 5 } });
    const brand = await db.brand.create({ data: { organizationId: org.id, name: "Send Stats Brand", slug: `ss-${suffix}`, niche: "finance" } });
    Object.assign(ids, { org: org.id, plan: plan.id, brand: brand.id });
    const t = tenantDb(org.id);
    ids.calPub = (await t.calendarPublication.create({ data: { organizationId: org.id, brandId: brand.id, code: CODE, name: "Weekly" } })).id;
    const issue = (publicationCode: string, title: string, subjectLines: string[]) =>
      t.calendarIssue.create({ data: { organizationId: org.id, brandId: brand.id, publicationCode, title, subjectLines, mailDate: new Date(`${DAY}T00:00:00Z`) }, select: { id: true } }).then((r) => r.id);
    ids.issueA = await issue(CODE, "Other topic", ["Unrelated subject"]);
    ids.issueB = await issue(CODE, "Charts", ["Three charts, one idea"]);
    ids.issueMb = await issue(MB, "Morning", []);
    ids.issueHl = await issue(HL, "Health letter", []);

    await platformTx(async (tx) => {
      const own = await tx.ispyPublisher.create({ data: { name: `Own House ${S}`, type: "INTERNAL", linkedOrganizationId: org.id } });
      const healthHouse = await tx.ispyPublisher.create({ data: { name: `Health House ${S}`, type: "INTERNAL", feed: "HEALTH", linkedOrganizationId: org.id } });
      const other = await tx.ispyPublisher.create({ data: { name: `Other House ${S}`, type: "COMPETITOR" } });
      ids.publishers = [own.id, healthHouse.id, other.id];
      // Linked to the Publication Setup record: stands for CODE even with a different registry code.
      ids.linked = (await tx.ispyPublication.create({ data: { publisherId: own.id, name: `Weekly ${S}`, code: `X${S.slice(0, 5)}`, linkedCalendarPublicationId: ids.calPub } })).id;
      // Same pub code as the MB issues, tagged to the brand.
      ids.tagged = (await tx.ispyPublication.create({ data: { publisherId: own.id, name: `Morning ${S}`, code: MB, linkedBrandId: brand.id } })).id;
      ids.health = (await tx.ispyPublication.create({ data: { publisherId: healthHouse.id, name: `Health ${S}`, code: HL, linkedBrandId: brand.id } })).id;
      // Another publisher's publication with the same code: never this brand's.
      ids.foreign = (await tx.ispyPublication.create({ data: { publisherId: other.id, name: `Not ours ${S}`, code: CODE } })).id;
      const send = async (publicationId: string, publisherId: string, subject: string, mailed: number, opens: number, clicks: number, revenueCents: number) =>
        (
          await tx.mailingSend.create({
            data: {
              mailDate: new Date(`${DAY}T00:00:00Z`),
              subject,
              subjectKey: `${subject.toLowerCase()} ${S}`,
              elistRaw: `L${S} - List`,
              listCode: `L${S}`,
              mailed,
              opens,
              clicks,
              revenueCents: BigInt(revenueCents),
              publicationId,
              publisherId,
              linkStatus: "linked",
            },
            select: { id: true },
          })
        ).id;
      ids.sends.push(await send(ids.linked, own.id, "Three charts, one idea", 10000, 4000, 300, 120050));
      ids.sends.push(await send(ids.linked, own.id, "Three charts, one idea", 1000, 100, 10, 0));
      ids.sends.push(await send(ids.linked, own.id, "{{fname}}, an unrelated subject", 500, 100, 5, 0));
      ids.sends.push(await send(ids.tagged, own.id, "Coffee and markets", 8000, 2400, 160, 0));
      ids.sends.push(await send(ids.health, healthHouse.id, "Sleep better", 2000, 600, 40, 0));
      ids.sends.push(await send(ids.foreign, other.id, "Three charts, one idea", 99999, 1, 1, 0));
    });
  });

  afterAll(async () => {
    await platformTx(async (tx) => {
      await tx.mailingSend.deleteMany({ where: { id: { in: ids.sends } } });
      await tx.ispyPublication.deleteMany({ where: { publisherId: { in: ids.publishers } } });
      await tx.ispyPublisher.deleteMany({ where: { id: { in: ids.publishers } } });
    });
    await rawPrisma().organization.deleteMany({ where: { id: ids.org } });
    await rawPrisma().plan.deleteMany({ where: { id: ids.plan } });
  });

  it("finds the brand's registry publications and leaves other publishers' out", async () => {
    const registry = await brandRegistryPublications(ids.org, ids.brand);
    expect(registry.get(ids.linked)).toBe(CODE);
    expect(registry.get(ids.tagged)).toBe(MB);
    expect(registry.get(ids.health)).toBe(HL);
    expect(registry.has(ids.foreign)).toBe(false);
  });

  it("matches sends to issues by mail date + publication, subject as the tie-breaker, and sums them", async () => {
    const one = await issueSendStats({ organizationId: ids.org, brandId: ids.brand, market: "financial", issue: { id: ids.issueB, publicationCode: CODE, mailDate: DAY } });
    expect(one?.sends.map((s) => s.mailed).sort((a, b) => a - b)).toEqual([1000, 10000]);
    expect(one?.stats).toMatchObject({ sends: 2, mailed: 11000, opens: 4100, clicks: 310, revenueCents: 120050 });
    expect(one?.stats.openRate).toBeCloseTo(4100 / 11000);
    const other = await issueSendStats({ organizationId: ids.org, brandId: ids.brand, market: "financial", issue: { id: ids.issueA, publicationCode: CODE, mailDate: DAY } });
    expect(other?.stats).toMatchObject({ sends: 1, mailed: 500 });
    const byIssue = await statsForIssues({ organizationId: ids.org, brandId: ids.brand, market: "financial", issues: [{ id: ids.issueMb, mailDate: DAY }] });
    expect(byIssue.get(ids.issueMb)).toMatchObject({ mailed: 8000, clicks: 160 });
    expect(await issueSendStats({ organizationId: ids.org, brandId: ids.brand, market: "financial", issue: { id: ids.issueA, publicationCode: CODE, mailDate: null } })).toBeNull();
  });

  it("follows the Reporting market: a health send shows only to the health market or all", async () => {
    const financial = await matchedRange({ organizationId: ids.org, brandId: ids.brand, market: "financial", from: DAY, to: DAY });
    expect(financial.sends).toHaveLength(4);
    expect(financial.byIssue.has(ids.issueHl)).toBe(false);
    const all = await loadBrandSends({ organizationId: ids.org, brandId: ids.brand, market: "all", from: DAY, to: DAY });
    expect(all.map((s) => s.pubCode).sort()).toEqual([CODE, CODE, CODE, HL, MB].sort());
    const health = await matchedRange({ organizationId: ids.org, brandId: ids.brand, market: "health", from: DAY, to: DAY });
    expect([...health.byIssue.keys()]).toEqual([ids.issueHl]);
    // The other publisher's 99,999 mailed never counts.
    expect(all.some((s) => s.mailed === 99999)).toBe(false);
  });
});
