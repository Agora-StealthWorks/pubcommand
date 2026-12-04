import { randomBytes } from "node:crypto";
import { execSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rawPrisma, tenantDb } from "@pubcommand/db";
import { zonedToUtc } from "../../../../../modules/editorial/cub";
import { addDays, todayIn } from "../../../../../modules/editorial/dates";
import { runCubTickForOrg } from "./cub-emails";
import { createEvent, extendOpenSeries, type EventInput } from "./events";
import { purgeFromTrash, restoreFromTrash, trashSeries } from "./trash";

/**
 * Marketing Calendar additions against the local database: CUB email job
 * idempotency, trash/restore of a series, and series extension.
 */
describe("marketing calendar (database)", () => {
  const db = rawPrisma();
  const suffix = randomBytes(4).toString("hex");
  const ids = { org: "", plan: "", brand: "" };
  const ET = "America/New_York";

  beforeAll(async () => {
    delete process.env.RESEND_API_KEY;
    process.env.AUTH_SECRET ||= "calendar-test-secret-0123456789";
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", {
      cwd: new URL("../../../../../packages/db", import.meta.url).pathname,
      env: process.env,
      stdio: "ignore",
    });
    const plan = await db.plan.create({ data: { key: `cal-${suffix}`, name: "Calendar test", seatLimit: 5, monthlyPriceCents: 0 } });
    const org = await db.organization.create({ data: { name: `Calendar ${suffix}`, slug: `cal-${suffix}`, planId: plan.id, seatLimit: 5 } });
    const brand = await tenantDb(org.id).brand.create({ data: { organizationId: org.id, name: "Brand", slug: `b-${suffix}`, niche: "finance" } });
    Object.assign(ids, { org: org.id, plan: plan.id, brand: brand.id });
  });

  afterAll(async () => {
    if (ids.org) await db.organization.deleteMany({ where: { id: ids.org } });
    if (ids.plan) await db.plan.deleteMany({ where: { id: ids.plan } });
  });

  const blankEvent = (name: string, eventDate: string): EventInput => ({
    name,
    eventType: null,
    format: null,
    stage: "Planned",
    marketingStart: null,
    eventDate,
    eventEnd: null,
    marketingEnd: null,
    startTime: null,
    endTime: null,
    channels: [],
    hosts: [],
    offer: null,
    promoCode: null,
    ctaLink: null,
    registrationLink: null,
    replayLink: null,
    notes: null,
    peakAttendance: null,
    avgAttendance: null,
    registrations: null,
    newSubscribers: null,
    leads: null,
    orders: null,
    revenue: null,
    messages: null,
  });

  it("sends each CUB email once: reminder after 9:05 ET the business day before, then 'revisions ready'", async () => {
    const t = tenantDb(ids.org);
    const dueAt = zonedToUtc("2026-11-19", "15:30", ET);
    const round = await t.calendarCubRound.create({
      data: {
        organizationId: ids.org,
        brandId: ids.brand,
        promoName: "Gold promo",
        draftFilename: "draft.docx",
        draftMime: "application/octet-stream",
        draftSize: 4,
        draftData: new Uint8Array([1, 2, 3, 4]),
        dueAt,
        reviewToken: randomBytes(16).toString("hex"),
        ownerToken: randomBytes(16).toString("hex"),
        initiatorEmail: "writer@example.test",
        reviewerEmails: ["r1@example.test", "r2@example.test"],
        publicBase: "http://example.localhost:3000",
        requestSentAt: zonedToUtc("2026-11-17", "10:00", ET),
        createdAt: zonedToUtc("2026-11-17", "10:00", ET),
      },
    });
    expect(await runCubTickForOrg(ids.org, zonedToUtc("2026-11-18", "09:00", ET))).toMatchObject({ reminders: 0, completions: 0 });
    expect(await runCubTickForOrg(ids.org, zonedToUtc("2026-11-18", "09:15", ET))).toMatchObject({ reminders: 1, completions: 0 });
    expect(await runCubTickForOrg(ids.org, zonedToUtc("2026-11-18", "09:30", ET))).toMatchObject({ reminders: 0, completions: 0 });
    expect(await runCubTickForOrg(ids.org, zonedToUtc("2026-11-19", "15:45", ET))).toMatchObject({ reminders: 0, completions: 1 });
    expect(await runCubTickForOrg(ids.org, zonedToUtc("2026-11-19", "16:00", ET))).toMatchObject({ reminders: 0, completions: 0 });
    const logs = await t.calendarEmailLog.findMany({ where: { roundId: round.id }, orderBy: { createdAt: "asc" } });
    expect(logs.map((l) => [l.kind, l.status, l.recipients])).toEqual([
      ["cub-reminder", "logged", 2],
      ["cub-complete", "logged", 1],
    ]);
  });

  it("trashes a series with its occurrences and restores exactly those", async () => {
    const start = addDays(todayIn(), 7);
    const { id } = await createEvent({ organizationId: ids.org, brandId: ids.brand, actorId: null, data: blankEvent("Weekly call", start), repeat: "weekly", until: addDays(start, 21) });
    const t = tenantDb(ids.org);
    const anchor = await t.calendarEvent.findFirst({ where: { id } });
    const seriesId = anchor!.seriesId!;
    // One occurrence was deleted on its own earlier; it must stay in the trash.
    const lone = await t.calendarEvent.findFirst({ where: { seriesId, id: { not: id } }, orderBy: { eventDate: "desc" } });
    await t.calendarEvent.updateMany({ where: { id: lone!.id }, data: { deletedAt: new Date(Date.now() - 60_000) } });
    expect(await trashSeries(ids.org, ids.brand, seriesId)).toBe(3);
    expect(await t.calendarEvent.count({ where: { seriesId, deletedAt: null } })).toBe(0);
    expect(await restoreFromTrash(ids.org, ids.brand, "event", id)).toMatchObject({ error: expect.stringMatching(/series/) });
    const restored = await restoreFromTrash(ids.org, ids.brand, "series", seriesId);
    expect("events" in restored && restored.events.length).toBe(3);
    expect(await t.calendarEvent.count({ where: { seriesId, deletedAt: null } })).toBe(3);
    expect((await t.calendarEvent.findFirst({ where: { id: lone!.id } }))?.deletedAt).not.toBeNull();
    // Deleting for good removes the row.
    expect(await purgeFromTrash(ids.org, ids.brand, "event", lone!.id)).toBe(1);
    expect(await t.calendarEvent.count({ where: { id: lone!.id } })).toBe(0);
  });

  it("extends open-ended series ahead and is idempotent", async () => {
    const today = todayIn();
    const { id } = await createEvent({ organizationId: ids.org, brandId: ids.brand, actorId: null, data: blankEvent("Open-ended", today), repeat: "weekly", until: null });
    const t = tenantDb(ids.org);
    const seriesId = (await t.calendarEvent.findFirst({ where: { id } }))!.seriesId!;
    const before = await t.calendarEvent.count({ where: { seriesId } });
    // Two months later the horizon has moved, so new weeks are planned.
    const later = addDays(today, 61);
    const first = await extendOpenSeries(ids.org, later);
    expect(first.created).toBeGreaterThanOrEqual(8);
    expect(await t.calendarEvent.count({ where: { seriesId } })).toBe(before + first.created);
    expect((await extendOpenSeries(ids.org, later)).created).toBe(0);
  });
});
