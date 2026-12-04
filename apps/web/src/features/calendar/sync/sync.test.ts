import { randomBytes } from "node:crypto";
import { execSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { platformTx, rawPrisma, tenantDb } from "@pubcommand/db";
import type { FetchLike } from "../../../../../../modules/editorial/sync-providers";

vi.mock("server-only", () => ({}));

/**
 * Calendar sync against the local database: subscribe links are stored as hashes, work without a session,
 * show only brands the person may read and stop at once when turned off; a direct sync run creates, updates and
 * deletes remote events through the item map. Creates its own organization, people and records.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";
process.env.AUTH_SECRET ??= "calendar-sync-test-secret-0123456789";

const { createFeedToken, findFeedToken, hashFeedToken, regenerateFeedToken, revokeFeedToken } = await import("./feed-tokens");
const { serveFeed } = await import("./feed");
const { runConnectionSync, sealToken, dueConnections } = await import("./connections");

const suffix = randomBytes(4).toString("hex");
const slug = `cs-${suffix}`;
const ids = { org: "", plan: "", brand: "", other: "", reader: "", outsider: "", issue: "", otherIssue: "", promo: "", connection: "" };

function day(offset: number): Date {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + offset);
  return d;
}

describe("calendar sync (database)", () => {
  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    const db = rawPrisma();
    const plan = await db.plan.create({ data: { key: `cs-${suffix}`, name: "Calendar sync test", seatLimit: 5, monthlyPriceCents: 0 } });
    await db.planModule.create({ data: { planId: plan.id, moduleId: "editorial" } });
    const org = await db.organization.create({ data: { name: `Sync Org ${suffix}`, slug, planId: plan.id, seatLimit: 5 } });
    const brand = await db.brand.create({ data: { organizationId: org.id, name: "Sync Brand", slug: `csb-${suffix}`, niche: "finance" } });
    const other = await db.brand.create({ data: { organizationId: org.id, name: "Other Brand", slug: `cso-${suffix}`, niche: "finance" } });
    const reader = await db.user.create({ data: { email: `cs-reader-${suffix}@example.com`, name: "Rita Reader" } });
    const outsider = await db.user.create({ data: { email: `cs-out-${suffix}@example.com`, name: "Otto Outside" } });
    await platformTx(async (tx) => {
      const role = await tx.role.create({ data: { organizationId: org.id, slug: `cs-read-${suffix}`, name: "Reader" } });
      await tx.rolePermission.create({ data: { organizationId: org.id, roleId: role.id, permission: "editorial.read" } });
      const none = await tx.role.create({ data: { organizationId: org.id, slug: `cs-none-${suffix}`, name: "Nothing" } });
      await tx.membership.create({ data: { organizationId: org.id, userId: reader.id, roleId: role.id, status: "ACTIVE" } });
      await tx.membership.create({ data: { organizationId: org.id, userId: outsider.id, roleId: none.id, status: "ACTIVE" } });
    });
    const t = tenantDb(org.id);
    const issue = await t.calendarIssue.create({ data: { organizationId: org.id, brandId: brand.id, publicationCode: "XAI", title: "Weekly, update; one", mailDate: day(3), body: "SECRET BODY TEXT" } });
    const otherIssue = await t.calendarIssue.create({ data: { organizationId: org.id, brandId: other.id, publicationCode: "OTH", title: "Other brand issue", mailDate: day(4) } });
    const promo = await t.calendarPromo.create({ data: { organizationId: org.id, brandId: brand.id, name: "Big Launch", launchDate: day(10), notes: "SECRET PROMO NOTES" } });
    Object.assign(ids, { org: org.id, plan: plan.id, brand: brand.id, other: other.id, reader: reader.id, outsider: outsider.id, issue: issue.id, otherIssue: otherIssue.id, promo: promo.id });
  });

  afterAll(async () => {
    await rawPrisma().organization.deleteMany({ where: { id: ids.org } });
    await rawPrisma().plan.deleteMany({ where: { id: ids.plan } });
    await rawPrisma().user.deleteMany({ where: { id: { in: [ids.reader, ids.outsider] } } });
  });

  it("stores only a hash of the token, and audits making it", async () => {
    const made = await createFeedToken({ organizationId: ids.org, userId: ids.reader, brandId: ids.brand });
    const row = await tenantDb(ids.org).calendarFeedToken.findFirst({ where: { id: made.id } });
    expect(row!.tokenHash).toBe(hashFeedToken(made.token));
    expect(row!.tokenHash).not.toContain(made.token);
    expect(made.token.startsWith(row!.prefix)).toBe(true);
    expect(await findFeedToken(ids.org, made.token)).toMatchObject({ id: made.id, userId: ids.reader });
    expect(await findFeedToken(ids.org, `${made.token}x`)).toBeNull();
    const audit = await platformTx((tx) => tx.auditLog.findFirst({ where: { organizationId: ids.org, action: "calendar.feed.created", targetId: made.id } }));
    expect(audit?.targetType).toBe("calendar_feed_token");
  });

  it("serves the brand's dates without a session, never the body or promo notes, and stops when turned off", async () => {
    const made = await createFeedToken({ organizationId: ids.org, userId: ids.reader, brandId: ids.brand });
    const response = await serveFeed(slug, `${made.token}.ics`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/calendar");
    const body = (await response.text()).replace(/\r\n /g, "");
    expect(body).toContain(`UID:issue-${ids.issue}@calendar.pubcommand`);
    expect(body).toContain("SUMMARY:XAI: Weekly\\, update\\; one");
    expect(body).toContain("SUMMARY:Promo launch: Big Launch");
    expect(body).not.toContain("Other brand issue");
    expect(body).not.toContain("SECRET");
    // The same token on another organization's host does nothing.
    expect((await serveFeed("no-such-org-zz", made.token)).status).toBe(404);

    expect(await revokeFeedToken({ organizationId: ids.org, actorId: ids.reader, id: made.id })).toBe(true);
    expect((await serveFeed(slug, made.token)).status).toBe(404);
  });

  it("an all-brands link shows every brand the person may read; a person without Calendar access gets nothing", async () => {
    const all = await createFeedToken({ organizationId: ids.org, userId: ids.reader, brandId: null });
    const body = await (await serveFeed(slug, all.token)).text();
    expect(body).toContain("Other brand issue");
    const outsider = await createFeedToken({ organizationId: ids.org, userId: ids.outsider, brandId: null });
    expect((await serveFeed(slug, outsider.token)).status).toBe(404);
  });

  it("a new link replaces the old one", async () => {
    const first = await createFeedToken({ organizationId: ids.org, userId: ids.reader, brandId: ids.brand });
    const second = await regenerateFeedToken({ organizationId: ids.org, userId: ids.reader, id: first.id });
    expect(second).not.toBeNull();
    expect(await findFeedToken(ids.org, first.token)).toBeNull();
    expect((await serveFeed(slug, second!.token)).status).toBe(200);
    // Someone else cannot regenerate (or revoke) your link.
    expect(await regenerateFeedToken({ organizationId: ids.org, userId: ids.outsider, id: second!.id })).toBeNull();
    expect(await revokeFeedToken({ organizationId: ids.org, actorId: ids.outsider, id: second!.id })).toBe(false);
  });

  it("a direct sync run creates, then updates, then deletes remote events through the item map", async () => {
    const calls: { method: string; url: string; body: Record<string, unknown> | null }[] = [];
    let next = 0;
    const fetchImpl: FetchLike = async (url, init) => {
      calls.push({ method: init?.method ?? "GET", url, body: init?.body ? (JSON.parse(init.body) as Record<string, unknown>) : null });
      const created = init?.method === "POST";
      return { ok: true, status: created ? 201 : init?.method === "DELETE" ? 204 : 200, json: async () => (created ? { id: `remote-${++next}` } : {}), text: async () => "" };
    };
    const t = tenantDb(ids.org);
    const connection = await t.calendarSyncConnection.create({
      data: {
        organizationId: ids.org,
        userId: ids.reader,
        provider: "google",
        accountEmail: "team@example.com",
        calendarId: "team-cal",
        calendarName: "Team",
        brandIds: [ids.brand],
        refreshTokenEnc: sealToken("refresh"),
        accessTokenEnc: sealToken("access"),
        tokenExpiresAt: new Date(Date.now() + 3600_000),
        status: "active",
      },
    });
    ids.connection = connection.id;
    expect(connection.refreshTokenEnc).not.toContain("refresh");
    expect((await dueConnections()).some((c) => c.id === connection.id)).toBe(true);

    const first = await runConnectionSync(ids.org, connection.id, { fetchImpl });
    expect(first).toMatchObject({ created: 2, updated: 0, deleted: 0, failed: 0, error: null });
    expect(calls.every((c) => c.url.startsWith("https://www.googleapis.com/calendar/v3/calendars/team-cal/events"))).toBe(true);
    expect(JSON.stringify(calls)).not.toContain("SECRET");
    expect(await t.calendarSyncItem.count({ where: { connectionId: connection.id } })).toBe(2);
    expect((await dueConnections()).some((c) => c.id === connection.id)).toBe(false);

    // Nothing changed: nothing is sent.
    calls.length = 0;
    expect(await runConnectionSync(ids.org, connection.id, { fetchImpl })).toMatchObject({ created: 0, updated: 0, deleted: 0 });
    expect(calls).toHaveLength(0);

    // A rename updates the same remote event.
    await t.calendarIssue.updateMany({ where: { id: ids.issue }, data: { title: "Renamed issue" } });
    const issueItem = await t.calendarSyncItem.findFirst({ where: { connectionId: connection.id, itemKey: `issue:${ids.issue}` } });
    expect(await runConnectionSync(ids.org, connection.id, { fetchImpl })).toMatchObject({ updated: 1, created: 0 });
    expect(calls[0]).toMatchObject({ method: "PUT", url: expect.stringContaining(`/events/${issueItem!.remoteId}`), body: expect.objectContaining({ summary: "XAI: Renamed issue" }) });

    // A deleted issue is removed remotely, and its map row goes.
    calls.length = 0;
    await t.calendarIssue.updateMany({ where: { id: ids.issue }, data: { deletedAt: new Date() } });
    expect(await runConnectionSync(ids.org, connection.id, { fetchImpl })).toMatchObject({ deleted: 1 });
    expect(calls[0]).toMatchObject({ method: "DELETE", url: expect.stringContaining(`/events/${issueItem!.remoteId}`) });
    expect(await t.calendarSyncItem.count({ where: { connectionId: connection.id, itemKey: `issue:${ids.issue}` } })).toBe(0);
  });

  it("a revoked grant marks the connection to connect again", async () => {
    const t = tenantDb(ids.org);
    await t.calendarSyncConnection.updateMany({ where: { id: ids.connection }, data: { accessTokenEnc: null, tokenExpiresAt: null, syncRequestedAt: new Date() } });
    await t.calendarIssue.updateMany({ where: { id: ids.otherIssue }, data: { brandId: ids.brand } });
    process.env.GOOGLE_CALENDAR_CLIENT_ID = "id";
    process.env.GOOGLE_CALENDAR_CLIENT_SECRET = "secret";
    const fetchImpl: FetchLike = async () => ({ ok: false, status: 400, json: async () => ({}), text: async () => JSON.stringify({ error: "invalid_grant" }) });
    const result = await runConnectionSync(ids.org, ids.connection, { fetchImpl });
    expect(result.error).toContain("Connect it again");
    expect((await t.calendarSyncConnection.findFirst({ where: { id: ids.connection } }))?.status).toBe("needs_reconnect");
    delete process.env.GOOGLE_CALENDAR_CLIENT_ID;
    delete process.env.GOOGLE_CALENDAR_CLIENT_SECRET;
  });
});
