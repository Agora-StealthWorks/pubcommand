import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformTx, rawPrisma, tenantDb } from "@pubcommand/db";
import { brandDailyTotals, brandRegistryPublications, issueSendStats, loadBrandSends, matchedIssuesBetween, matchedRange, statsForIssues } from "./send-stats";

/**
 * Calendar send stats from Reporting's mailing sends against the local database: a brand's registry publications
 * (linked to its Publication Setup record, or carrying the issue's pub code and tagged to the brand), sends matched to
 * issues by mail date + publication with the subject as the tie-breaker, the Reporting market rule, and another
 * publisher's same-code publication left out, another brand of the same organization never seeing a publication tagged
 * to a sibling brand, and Analytics summed in SQL. Creates its own organization, registry rows and sends (far-future dates).
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const suffix = randomBytes(4).toString("hex");
const S = suffix.toUpperCase();
const DAY = "2098-03-02";
const ids = { org: "", plan: "", brand: "", brandB: "", xaiB: "", issueXaiA: "", issueXaiB: "", calPub: "", publishers: [] as string[], linked: "", tagged: "", health: "", foreign: "", sends: [] as string[], issueA: "", issueB: "", issueMb: "", issueHl: "" };
const CODE = `W${S.slice(0, 5)}`;
const MB = `M${S.slice(0, 5)}`;
const HL = `H${S.slice(0, 5)}`;
const XAI = `X${S.slice(1, 6)}A`;

describe("calendar send stats from Reporting", () => {
  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    const db = rawPrisma();
    const plan = await db.plan.create({ data: { key: `ss-${suffix}`, name: "Send stats test", seatLimit: 5, monthlyPriceCents: 0 } });
    const org = await db.organization.create({ data: { name: `SS ${suffix}`, slug: `ss-${suffix}`, planId: plan.id, seatLimit: 5 } });
    const brand = await db.brand.create({ data: { organizationId: org.id, name: "Send Stats Brand", slug: `ss-${suffix}`, niche: "finance" } });
    const brandB = await db.brand.create({ data: { organizationId: org.id, name: "Sibling Brand", slug: `ssb-${suffix}`, niche: "finance" } });
    Object.assign(ids, { org: org.id, plan: plan.id, brand: brand.id, brandB: brandB.id });
    const t = tenantDb(org.id);
    ids.calPub = (await t.calendarPublication.create({ data: { organizationId: org.id, brandId: brand.id, code: CODE, name: "Weekly" } })).id;
    const issue = (publicationCode: string, title: string, subjectLines: string[]) =>
      t.calendarIssue.create({ data: { organizationId: org.id, brandId: brand.id, publicationCode, title, subjectLines, mailDate: new Date(`${DAY}T00:00:00Z`) }, select: { id: true } }).then((r) => r.id);
    ids.issueA = await issue(CODE, "Other topic", ["Unrelated subject"]);
    ids.issueB = await issue(CODE, "Charts", ["Three charts, one idea"]);
    ids.issueMb = await issue(MB, "Morning", []);
    ids.issueHl = await issue(HL, "Health letter", []);
    // Both brands use the code XAI; only brand B has the registry publication.
    ids.issueXaiA = await issue(XAI, "Brand A's XAI issue", []);
    ids.issueXaiB = (
      await t.calendarIssue.create({ data: { organizationId: org.id, brandId: brandB.id, publicationCode: XAI, title: "Brand B's XAI issue", subjectLines: [], mailDate: new Date(`${DAY}T00:00:00Z`) }, select: { id: true } })
    ).id;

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
      // The organization's publisher, tagged to brand B only.
      ids.xaiB = (await tx.ispyPublication.create({ data: { publisherId: own.id, name: `XAI ${S}`, code: XAI, linkedBrandId: brandB.id } })).id;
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
      ids.sends.push(await send(ids.xaiB, own.id, "Brand B news", 7777, 777, 77, 0));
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
    expect(registry.has(ids.xaiB)).toBe(false);
  });

  it("never shows a sibling brand's publication: two brands use XAI, only brand B has the registry row", async () => {
    const a = await loadBrandSends({ organizationId: ids.org, brandId: ids.brand, market: "all", from: DAY, to: DAY });
    expect(a.sends.some((s) => s.mailed === 7777)).toBe(false);
    expect(await issueSendStats({ organizationId: ids.org, brandId: ids.brand, market: "all", issue: { id: ids.issueXaiA, publicationCode: XAI, mailDate: DAY } })).toBeNull();
    const b = await issueSendStats({ organizationId: ids.org, brandId: ids.brandB, market: "all", issue: { id: ids.issueXaiB, publicationCode: XAI, mailDate: DAY } });
    expect(b?.stats.mailed).toBe(7777);
  });

  it("matches sends to issues by mail date + publication, subject as the tie-breaker, and sums them", async () => {
    const one = await issueSendStats({ organizationId: ids.org, brandId: ids.brand, market: "financial", issue: { id: ids.issueB, publicationCode: CODE, mailDate: DAY } });
    expect(one?.sends.map((s) => s.mailed).sort((a, b) => a - b)).toEqual([1000, 10000]);
    expect(one?.stats).toMatchObject({ sends: 2, mailed: 11000, opens: 4100, clicks: 310, revenueCents: 120050 });
    expect(one?.stats.openRate).toBeCloseTo(4100 / 11000);
    const other = await issueSendStats({ organizationId: ids.org, brandId: ids.brand, market: "financial", issue: { id: ids.issueA, publicationCode: CODE, mailDate: DAY } });
    expect(other?.stats).toMatchObject({ sends: 1, mailed: 500 });
    // Only the shown issue's own (publication, day) is read; the other issues on other keys are not returned.
    const byIssue = await statsForIssues({ organizationId: ids.org, brandId: ids.brand, market: "financial", issues: [{ id: ids.issueMb, publicationCode: MB, mailDate: DAY }] });
    expect([...byIssue.keys()]).toEqual([ids.issueMb]);
    expect(byIssue.get(ids.issueMb)).toMatchObject({ mailed: 8000, clicks: 160 });
    const ww = await matchedIssuesBetween({ organizationId: ids.org, brandId: ids.brand, market: "financial", from: DAY, to: DAY });
    expect(ww.byIssueSends.get(ids.issueB)?.length).toBe(2);
    expect(await issueSendStats({ organizationId: ids.org, brandId: ids.brand, market: "financial", issue: { id: ids.issueA, publicationCode: CODE, mailDate: null } })).toBeNull();
  });

  it("follows the Reporting market: a health send shows only to the health market or all", async () => {
    const financial = await matchedRange({ organizationId: ids.org, brandId: ids.brand, market: "financial", from: DAY, to: DAY });
    expect(financial.sends).toHaveLength(4);
    expect(financial).toMatchObject({ total: 4, page: 1, pages: 1 });
    // Newest first, biggest first within a day.
    expect(financial.sends[0]!.mailed).toBe(10000);
    expect(financial.byIssue.has(ids.issueHl)).toBe(false);
    const { sends: all } = await loadBrandSends({ organizationId: ids.org, brandId: ids.brand, market: "all", from: DAY, to: DAY });
    expect(all.map((s) => s.pubCode).sort()).toEqual([CODE, CODE, CODE, HL, MB].sort());
    const health = await matchedRange({ organizationId: ids.org, brandId: ids.brand, market: "health", from: DAY, to: DAY });
    expect([...health.byIssue.keys()]).toEqual([ids.issueHl]);
    // The other publisher's 99,999 mailed never counts.
    expect(all.some((s) => s.mailed === 99999)).toBe(false);
  });

  it("pages the Sends table in SQL and matches each page on its own keys", async () => {
    const scope = { organizationId: ids.org, brandId: ids.brand, market: "financial" as const, from: DAY, to: DAY };
    const second = await loadBrandSends({ ...scope, page: 2, pageSize: 3 });
    expect(second).toMatchObject({ total: 4, page: 2, pages: 2 });
    expect(second.sends).toHaveLength(1);
    // A page past the end shows the last page.
    expect((await loadBrandSends({ ...scope, page: 9, pageSize: 3 })).page).toBe(2);
    // One send per page: the 1,000 send still finds issue B, its subject tie-breaker sees the whole day's sends.
    const registry = await brandRegistryPublications(ids.org, ids.brand);
    const pages = await Promise.all([1, 2, 3, 4].map((page) => matchedRange({ ...scope, registry, page, pageSize: 1 })));
    const pageOf1000 = pages.find((p) => p.sends[0]!.mailed === 1000)!;
    expect(pageOf1000.sends).toHaveLength(1);
    expect(pageOf1000.bySend.get(pageOf1000.sends[0]!.id)).toBe(ids.issueB);
  });

  it("sums Analytics in SQL by day and publication", async () => {
    const rows = await brandDailyTotals({ organizationId: ids.org, brandId: ids.brand, market: "all", from: DAY, to: DAY });
    const byPub = Object.fromEntries(rows.map((r) => [r.pub, r]));
    expect(rows).toHaveLength(3);
    expect(byPub[CODE]).toMatchObject({ day: DAY, sends: 3, mailed: 11500, opens: 4200, clicks: 315, revenue: 1200.5 });
    expect(byPub[MB]).toMatchObject({ sends: 1, mailed: 8000 });
  });
});
