import { randomBytes, randomUUID } from "node:crypto";
import { execSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { deleteUserAccount, platformTx, rawPrisma, removeOrganizationMember, tenantDb } from "@pubcommand/db";
import type { FetchLike } from "../../../../../../modules/editorial/sync-providers";

vi.mock("server-only", () => ({}));

/**
 * Calendar sync against the local database: subscribe links are stored as hashes, work without a session,
 * show only brands the person may read and stop at once when turned off; a direct sync run creates, updates and
 * deletes remote events through the item map. Creates its own organization, people and records.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";
process.env.AUTH_SECRET ??= "calendar-sync-test-secret-0123456789";

const { createFeedToken, findFeedToken, hashFeedToken, parseFeedToken, regenerateFeedToken, revokeFeedToken } = await import("./feed-tokens");
const { serveFeed } = await import("./feed");
const { loadLaunchDates } = await import("./launches");
const { disconnect, dueConnections, NOT_YOURS, remoteCalendars, requestSyncNow, runConnectionSync, saveConnection, sealToken, setSyncTarget, togglePause } = await import("./connections");

const suffix = randomBytes(4).toString("hex");
const slug = `cs-${suffix}`;
const slugB = `csb-${suffix}`;
const ids = { publisher: "", pubCode: "", legacy: "", targeted: "", org: "", orgB: "", plan: "", brand: "", other: "", reader: "", outsider: "", admin: "", leaver: "", deleted: "", issue: "", otherIssue: "", promo: "", connection: "" };

/** A Google connection straight in the database (no OAuth). */
async function makeConnection(userId: string, over: Record<string, unknown> = {}) {
  return tenantDb(ids.org).calendarSyncConnection.create({
    data: {
      organizationId: ids.org,
      userId,
      provider: "google",
      accountEmail: `acct-${randomBytes(3).toString("hex")}@example.com`,
      calendarId: "team-cal",
      calendarName: "Team",
      brandIds: [ids.brand],
      refreshTokenEnc: sealToken("refresh"),
      accessTokenEnc: sealToken("access"),
      tokenExpiresAt: new Date(Date.now() + 3600_000),
      status: "active",
      ...over,
    },
  });
}

/** A fake Google that records calls and hands out ids. */
function fakeGoogle(onCall?: (method: string, url: string) => Promise<void>) {
  const calls: { method: string; url: string }[] = [];
  let next = 0;
  const fetchImpl: FetchLike = async (url, init) => {
    const method = init?.method ?? "GET";
    calls.push({ method, url });
    await onCall?.(method, url);
    if (url.includes("/users/me/calendarList")) return { ok: true, status: 200, json: async () => ({ items: [{ id: "team-cal", summary: "Team" }, { id: "other-cal", summary: "Other" }] }), text: async () => "" };
    const created = method === "POST";
    return { ok: true, status: created ? 200 : method === "DELETE" ? 204 : 200, json: async () => (created ? { id: `remote-${++next}` } : {}), text: async () => "" };
  };
  return { calls, fetchImpl };
}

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
    const admin = await db.user.create({ data: { email: `cs-admin-${suffix}@example.com`, name: "Ada Admin" } });
    const leaver = await db.user.create({ data: { email: `cs-leave-${suffix}@example.com`, name: "Lee Leaver" } });
    const deleted = await db.user.create({ data: { email: `cs-del-${suffix}@example.com`, name: "Del Deleted" } });
    const orgB = await db.organization.create({ data: { name: `Sync Org B ${suffix}`, slug: slugB, planId: plan.id, seatLimit: 5 } });
    await platformTx(async (tx) => {
      const role = await tx.role.create({ data: { organizationId: org.id, slug: `cs-read-${suffix}`, name: "Reader" } });
      await tx.rolePermission.create({ data: { organizationId: org.id, roleId: role.id, permission: "editorial.read" } });
      const none = await tx.role.create({ data: { organizationId: org.id, slug: `cs-none-${suffix}`, name: "Nothing" } });
      await tx.membership.create({ data: { organizationId: org.id, userId: reader.id, roleId: role.id, status: "ACTIVE" } });
      await tx.membership.create({ data: { organizationId: org.id, userId: outsider.id, roleId: none.id, status: "ACTIVE" } });
      const adminRole = await tx.role.create({ data: { organizationId: org.id, slug: `cs-admin-${suffix}`, name: "Admin" } });
      for (const permission of ["editorial.read", "settings.manage"]) await tx.rolePermission.create({ data: { organizationId: org.id, roleId: adminRole.id, permission } });
      await tx.membership.create({ data: { organizationId: org.id, userId: admin.id, roleId: adminRole.id, status: "ACTIVE" } });
      await tx.membership.create({ data: { organizationId: org.id, userId: leaver.id, roleId: role.id, status: "ACTIVE" } });
      await tx.membership.create({ data: { organizationId: org.id, userId: deleted.id, roleId: role.id, status: "ACTIVE" } });
    });
    const t = tenantDb(org.id);
    const issue = await t.calendarIssue.create({ data: { organizationId: org.id, brandId: brand.id, publicationCode: "XAI", title: "Weekly, update; one", mailDate: day(3), body: "SECRET BODY TEXT" } });
    const otherIssue = await t.calendarIssue.create({ data: { organizationId: org.id, brandId: other.id, publicationCode: "OTH", title: "Other brand issue", mailDate: day(4) } });
    // Launch dates come from promo projects: the promo's title, the registry publication's code, the project's stage.
    await db.$queryRaw`SELECT public.promo_project_stages_seed(${org.id}::uuid)`;
    const stage = async (name: string) => (await db.promoProjectStage.findFirstOrThrow({ where: { organizationId: org.id, brandId: null, name } })).id;
    const publisher = await db.ispyPublisher.create({ data: { name: `CS publisher ${suffix}`, linkedOrganizationId: org.id } });
    ids.publisher = publisher.id;
    const pub = await db.ispyPublication.create({ data: { publisherId: publisher.id, name: `CS pub ${suffix}`, code: `L${suffix.toUpperCase()}` } });
    ids.pubCode = pub.code!;
    const project = async (title: string, stageName: string, dates: { launchDate?: Date; targetedDate?: Date }, extra: Record<string, unknown> = {}) => {
      const made = await db.promo.create({ data: { organizationId: org.id, brandId: brand.id, title, lifecycle: "draft", visibility: "organization", visibilitySource: "draft", source: "promo_project", publicationRefId: pub.id } });
      return db.promoProject.create({ data: { organizationId: org.id, brandId: brand.id, promoId: made.id, stageId: await stage(stageName), notes: "SECRET PROMO NOTES", ...dates, ...extra } });
    };
    const legacy = randomUUID();
    const promo = await project("Big Launch", "Committed", { launchDate: day(10) }, { legacyCalendarPromoId: legacy });
    await project("Dropped Launch", "Cancelled", { launchDate: day(11) });
    await project("Tabled Launch", "Tabled", { launchDate: day(12) });
    await project("Just An Idea", "Idea", { launchDate: day(13) });
    await project("Done Launch", "Complete", { launchDate: day(14) });
    await project("Gone Launch", "Writing", { launchDate: day(15) }, { deletedAt: new Date() });
    const targeted = await project("Targeted Launch", "Writing", { targetedDate: day(16) });
    ids.legacy = legacy;
    ids.targeted = targeted.id;
    Object.assign(ids, { org: org.id, orgB: orgB.id, plan: plan.id, brand: brand.id, other: other.id, reader: reader.id, outsider: outsider.id, admin: admin.id, leaver: leaver.id, deleted: deleted.id, issue: issue.id, otherIssue: otherIssue.id, promo: promo.id });
  });

  afterAll(async () => {
    await rawPrisma().organization.deleteMany({ where: { id: { in: [ids.org, ids.orgB] } } });
    await rawPrisma().ispyPublisher.deleteMany({ where: { id: ids.publisher } });
    await rawPrisma().plan.deleteMany({ where: { id: ids.plan } });
    await rawPrisma().user.deleteMany({ where: { id: { in: [ids.reader, ids.outsider, ids.admin, ids.leaver, ids.deleted] } } });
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
    // Cancelled, tabled and idea promos never leave PubCommand.
    expect(body).not.toContain("Dropped Launch");
    expect(body).not.toContain("Tabled Launch");
    expect(body).not.toContain("Just An Idea");
    expect(body).not.toContain("Done Launch");
    // Left out by the stage's flags, not its name: renaming the closed launch stage changes nothing.
    await rawPrisma().promoProjectStage.updateMany({ where: { organizationId: ids.org, brandId: null, name: "Complete" }, data: { name: "Shipped" } });
    const names = (await loadLaunchDates(ids.org, [ids.brand], "2000-01-01", "2100-01-01")).map((l) => l.name);
    expect(names).toContain("Big Launch");
    expect(names).not.toContain("Done Launch");
    await rawPrisma().promoProjectStage.updateMany({ where: { organizationId: ids.org, brandId: null, name: "Shipped" }, data: { name: "Complete" } });
    expect(body).not.toContain("Gone Launch");
    // A switched-over project keeps its old calendar promo's UID; the link opens the project.
    expect(body).toContain(`UID:launch-${ids.legacy}@calendar.pubcommand`);
    expect(body).toContain(`/editorial/promos/${ids.promo}`);
    expect(body).toContain(ids.pubCode);
    // Only a targeted date: shown as an estimate.
    expect(body).toContain("SUMMARY:Promo launch: Targeted Launch (est.)");
    expect(body).toContain(`UID:launch-${ids.targeted}@calendar.pubcommand`);
    // The same token on another organization's host does nothing.
    expect((await serveFeed("no-such-org-zz", made.token)).status).toBe(404);
    expect((await serveFeed(slugB, made.token)).status).toBe(404);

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

  it("a malformed link address is a 404, not an error", async () => {
    expect(parseFeedToken("%E0%A4%A")).toBeNull();
    expect((await serveFeed(slug, "%E0%A4%A.ics")).status).toBe(404);
  });

  it("keeps one link per person per brand choice: a new one turns the old one off (audited)", async () => {
    const first = await createFeedToken({ organizationId: ids.org, userId: ids.outsider, brandId: ids.other });
    const second = await createFeedToken({ organizationId: ids.org, userId: ids.outsider, brandId: ids.other });
    expect(second.replaced).toBe(1);
    expect(await tenantDb(ids.org).calendarFeedToken.count({ where: { userId: ids.outsider, brandId: ids.other, revokedAt: null } })).toBe(1);
    expect(await findFeedToken(ids.org, first.token)).toBeNull();
    const audit = await platformTx((tx) => tx.auditLog.findFirst({ where: { organizationId: ids.org, action: "calendar.feed.revoked", targetId: first.id } }));
    expect(audit).not.toBeNull();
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
    expect(first).toMatchObject({ created: 3, updated: 0, deleted: 0, failed: 0, error: null });
    expect(calls.every((c) => c.url.startsWith("https://www.googleapis.com/calendar/v3/calendars/team-cal/events"))).toBe(true);
    expect(JSON.stringify(calls)).not.toContain("SECRET");
    expect(await t.calendarSyncItem.count({ where: { connectionId: connection.id } })).toBe(3);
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

    // Renaming the promo updates its launch, which keeps the old calendar promo's key.
    calls.length = 0;
    const project = await rawPrisma().promoProject.findUniqueOrThrow({ where: { id: ids.promo }, select: { promoId: true } });
    await rawPrisma().promo.update({ where: { id: project.promoId }, data: { title: "Bigger Launch" } });
    const launchItem = await t.calendarSyncItem.findFirst({ where: { connectionId: connection.id, itemKey: `launch:${ids.legacy}` } });
    expect(await runConnectionSync(ids.org, connection.id, { fetchImpl })).toMatchObject({ updated: 1, created: 0 });
    expect(calls[0]).toMatchObject({ method: "PUT", url: expect.stringContaining(`/events/${launchItem!.remoteId}`), body: expect.objectContaining({ summary: "Promo launch: Bigger Launch" }) });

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

  it("an admin cannot use someone else's account: no calendar list, no target change, no Sync now; pause and disconnect only", async () => {
    const connection = await makeConnection(ids.reader);
    const { calls, fetchImpl } = fakeGoogle();
    const target = await setSyncTarget({ organizationId: ids.org, actorId: ids.admin, connectionId: connection.id, calendarId: "other-cal", allBrands: true, brandIds: [], fetchImpl });
    expect(target).toEqual({ ok: false, error: NOT_YOURS });
    await expect(remoteCalendars(connection, ids.admin, fetchImpl)).rejects.toThrow(NOT_YOURS);
    expect(await requestSyncNow({ organizationId: ids.org, actorId: ids.admin, connectionId: connection.id })).toEqual({ ok: false, error: NOT_YOURS });
    expect(calls).toHaveLength(0);
    // Someone without settings.manage cannot even pause it.
    expect(await togglePause({ organizationId: ids.org, actorId: ids.outsider, isAdmin: false, connectionId: connection.id })).toEqual({ ok: false, error: NOT_YOURS });
    expect(await togglePause({ organizationId: ids.org, actorId: ids.admin, isAdmin: true, connectionId: connection.id })).toEqual({ ok: true, paused: true });
    // The owner can still list calendars and change the target.
    expect((await setSyncTarget({ organizationId: ids.org, actorId: ids.reader, connectionId: connection.id, calendarId: "other-cal", allBrands: true, brandIds: [], fetchImpl })).ok).toBe(true);
    const after = await tenantDb(ids.org).calendarSyncConnection.findFirst({ where: { id: connection.id } });
    expect(after?.status).toBe("paused");
    expect(after?.calendarId).toBe("other-cal");
    expect(await disconnect({ organizationId: ids.org, actorId: ids.admin, isAdmin: true, connectionId: connection.id, fetchImpl })).toMatchObject({ ok: true });
    expect(await tenantDb(ids.org).calendarSyncConnection.count({ where: { id: connection.id } })).toBe(0);
  });

  it("a pause or calendar change during a run is not undone, and the stale run writes no items", async () => {
    const t = tenantDb(ids.org);
    const paused = await makeConnection(ids.reader, { calendarId: "pause-cal" });
    const pausing = fakeGoogle(async (method) => {
      if (method === "POST") await t.calendarSyncConnection.updateMany({ where: { id: paused.id }, data: { status: "paused" } });
    });
    const result = await runConnectionSync(ids.org, paused.id, { fetchImpl: pausing.fetchImpl });
    expect(result.created).toBe(0);
    expect(pausing.calls.filter((c) => c.method === "POST")).toHaveLength(1);
    const afterPause = await t.calendarSyncConnection.findFirst({ where: { id: paused.id } });
    expect(afterPause?.status).toBe("paused");
    expect(afterPause?.syncStartedAt).toBeNull();
    expect(await t.calendarSyncItem.count({ where: { connectionId: paused.id } })).toBe(0);

    const moved = await makeConnection(ids.reader, { calendarId: "old-cal" });
    const moving = fakeGoogle(async (method) => {
      if (method === "POST") await t.calendarSyncConnection.updateMany({ where: { id: moved.id }, data: { calendarId: "new-cal", syncStartedAt: null } });
    });
    await runConnectionSync(ids.org, moved.id, { fetchImpl: moving.fetchImpl });
    expect(await t.calendarSyncItem.count({ where: { connectionId: moved.id } })).toBe(0);
    const afterMove = await t.calendarSyncConnection.findFirst({ where: { id: moved.id } });
    expect(afterMove?.calendarId).toBe("new-cal");
    expect(afterMove?.lastSyncedAt).toBeNull();
    await t.calendarSyncConnection.deleteMany({ where: { id: { in: [paused.id, moved.id] } } });
  });

  it("connecting the same account again keeps a paused connection paused", async () => {
    const t = tenantDb(ids.org);
    const connection = await makeConnection(ids.reader, { status: "paused", accountEmail: "paused@example.com" });
    const saved = await saveConnection({ organizationId: ids.org, userId: ids.reader, provider: "google", email: "Paused@example.com", tokens: { accessToken: "a2", refreshToken: "r2", expiresAt: new Date(Date.now() + 3600_000) } });
    expect(saved).toMatchObject({ id: connection.id, reconnected: 1 });
    expect((await t.calendarSyncConnection.findFirst({ where: { id: connection.id } }))?.status).toBe("paused");
    await t.calendarSyncConnection.deleteMany({ where: { id: connection.id } });
  });

  it("waits out a back-off: a connection with retry_after in the future is not due", async () => {
    const t = tenantDb(ids.org);
    const connection = await makeConnection(ids.reader, { retryAfter: new Date(Date.now() + 10 * 60_000) });
    expect((await dueConnections()).some((c) => c.id === connection.id)).toBe(false);
    expect((await runConnectionSync(ids.org, connection.id, { fetchImpl: fakeGoogle().fetchImpl })).skipped).toBeTruthy();
    expect((await dueConnections(new Date(Date.now() + 11 * 60_000))).some((c) => c.id === connection.id)).toBe(true);
    await t.calendarSyncConnection.deleteMany({ where: { id: connection.id } });
  });

  it("pauses a connection whose owner is no longer a member, with a clear reason", async () => {
    const t = tenantDb(ids.org);
    const connection = await makeConnection(ids.leaver);
    await platformTx((tx) => tx.membership.updateMany({ where: { organizationId: ids.org, userId: ids.leaver }, data: { status: "DISABLED" } }));
    const { calls, fetchImpl } = fakeGoogle();
    await runConnectionSync(ids.org, connection.id, { fetchImpl });
    expect(calls).toHaveLength(0);
    const row = await t.calendarSyncConnection.findFirst({ where: { id: connection.id } });
    expect(row?.status).toBe("paused");
    expect(row?.lastError).toContain("no longer a member");
    await t.calendarSyncConnection.deleteMany({ where: { id: connection.id } });
  });

  it("removing a member or deleting an account drops their connections and turns off their links", async () => {
    const t = tenantDb(ids.org);
    await platformTx((tx) => tx.membership.updateMany({ where: { organizationId: ids.org, userId: ids.leaver }, data: { status: "ACTIVE" } }));
    await makeConnection(ids.leaver);
    await createFeedToken({ organizationId: ids.org, userId: ids.leaver, brandId: null });
    const membership = await platformTx((tx) => tx.membership.findFirst({ where: { organizationId: ids.org, userId: ids.leaver } }));
    const removed = await removeOrganizationMember({ organizationId: ids.org, membershipId: membership!.id, actorId: ids.admin });
    expect(removed.calendarGrants).toHaveLength(1);
    expect(await t.calendarSyncConnection.count({ where: { userId: ids.leaver } })).toBe(0);
    expect(await t.calendarFeedToken.count({ where: { userId: ids.leaver, revokedAt: null } })).toBe(0);

    await makeConnection(ids.deleted);
    const link = await createFeedToken({ organizationId: ids.org, userId: ids.deleted, brandId: ids.brand });
    const user = await rawPrisma().user.findUnique({ where: { id: ids.deleted } });
    const result = await deleteUserAccount({ actorId: ids.admin, userId: ids.deleted, confirm: user!.email });
    expect(result.calendarGrants).toHaveLength(1);
    expect(await t.calendarSyncConnection.count({ where: { userId: ids.deleted } })).toBe(0);
    expect(await findFeedToken(ids.org, link.token)).toBeNull();
  });
});
