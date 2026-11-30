import { execSync } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rawPrisma } from "@pubcommand/db";
import { applyResendEvent, listAllEmails, listOrgEmails, purgeOldEmailLog, recordEmail } from "./store";
import { parseResendEvent, verifyResendWebhook } from "./webhook";

/** The email log: recording sends, Resend webhook events (signature, opens, clicks, retries) and organization isolation. */

process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";
process.env.AUTH_SECRET ??= "local-dev-secret-at-least-16-chars";

const db = rawPrisma();
const suffix = randomBytes(4).toString("hex");
const ids = { plan: "", orgA: "", orgB: "" };

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
  const plan = await db.plan.create({ data: { key: `elog-${suffix}`, name: "Email log test", seatLimit: 5, monthlyPriceCents: 0 } });
  const a = await db.organization.create({ data: { name: `Log A ${suffix}`, slug: `loga-${suffix}`, planId: plan.id, seatLimit: 5 } });
  const b = await db.organization.create({ data: { name: `Log B ${suffix}`, slug: `logb-${suffix}`, planId: plan.id, seatLimit: 5 } });
  Object.assign(ids, { plan: plan.id, orgA: a.id, orgB: b.id });
});

afterAll(async () => {
  await db.emailMessage.deleteMany({ where: { resendId: { startsWith: `re-${suffix}` } } });
  if (ids.orgA) await db.organization.deleteMany({ where: { id: { in: [ids.orgA, ids.orgB] } } });
  if (ids.plan) await db.plan.deleteMany({ where: { id: ids.plan } });
  await db.$disconnect();
});

function sign(secret: string, id: string, timestamp: string, body: string) {
  return `v1,${createHmac("sha256", Buffer.from(secret.replace(/^whsec_/, ""), "base64")).update(`${id}.${timestamp}.${body}`).digest("base64")}`;
}

describe("Resend webhook signature", () => {
  const secret = `whsec_${Buffer.from("a-test-signing-secret").toString("base64")}`;
  const now = new Date("2026-11-30T12:00:00Z");
  const timestamp = String(Math.floor(now.getTime() / 1000));
  const body = '{"type":"email.opened"}';

  it("accepts a correctly signed, fresh delivery", () => {
    expect(verifyResendWebhook({ secret, id: "msg_1", timestamp, signature: `v1,bad ${sign(secret, "msg_1", timestamp, body)}`, body, now })).toBe(true);
  });

  it("refuses a wrong signature, a changed body, a stale timestamp or a missing header", () => {
    expect(verifyResendWebhook({ secret, id: "msg_1", timestamp, signature: sign("whsec_b3RoZXI=", "msg_1", timestamp, body), body, now })).toBe(false);
    expect(verifyResendWebhook({ secret, id: "msg_1", timestamp, signature: sign(secret, "msg_1", timestamp, body), body: `${body} `, now })).toBe(false);
    const old = String(Math.floor(now.getTime() / 1000) - 600);
    expect(verifyResendWebhook({ secret, id: "msg_1", timestamp: old, signature: sign(secret, "msg_1", old, body), body, now })).toBe(false);
    expect(verifyResendWebhook({ secret, id: null, timestamp, signature: sign(secret, "msg_1", timestamp, body), body, now })).toBe(false);
  });

  it("reads tracked events and ignores the rest", () => {
    expect(parseResendEvent('{"type":"email.clicked","created_at":"2026-11-30T12:00:00Z","data":{"email_id":"e1","click":{"link":"https://x.com/a"}}}')).toMatchObject({
      type: "email.clicked",
      emailId: "e1",
      url: "https://x.com/a",
    });
    expect(parseResendEvent('{"type":"email.sent","data":{"email_id":"e1"}}')).toBeNull();
    expect(parseResendEvent("not json")).toBeNull();
  });
});

describe("email log (database)", () => {
  it("records sends and counts opens and clicks once per webhook delivery", async () => {
    const resendId = `re-${suffix}-1`;
    await recordEmail({ organizationId: ids.orgA, kind: "form_notification", subject: "New response", fromHeader: "PubCommand <a@b.c>", recipients: ["Ann@Example.com"], resendId, status: "sent" });
    const event = (type: string, extra = "") => parseResendEvent(`{"type":"${type}","created_at":"2026-11-30T12:00:00Z","data":{"email_id":"${resendId}"${extra}}}`)!;
    expect(await applyResendEvent(`evt-${suffix}-1`, event("email.delivered"))).toBe("applied");
    expect(await applyResendEvent(`evt-${suffix}-2`, event("email.opened"))).toBe("applied");
    expect(await applyResendEvent(`evt-${suffix}-2`, event("email.opened"))).toBe("duplicate");
    expect(await applyResendEvent(`evt-${suffix}-3`, event("email.opened"))).toBe("applied");
    expect(await applyResendEvent(`evt-${suffix}-4`, event("email.clicked", ',"click":{"link":"https://pubcommand.com/x"}'))).toBe("applied");
    expect(await applyResendEvent(`evt-${suffix}-5`, { ...event("email.opened"), emailId: "someone-else" })).toBe("unknown");
    const row = (await listOrgEmails(ids.orgA, { search: "ann@example.com" }))[0]!;
    expect(row).toMatchObject({ status: "delivered", openCount: 2, clickCount: 1, lastClickedUrl: "https://pubcommand.com/x", recipients: ["ann@example.com"] });
  });

  it("deletes entries older than 180 days, with their events", async () => {
    await recordEmail({ organizationId: ids.orgA, kind: "other", subject: `Old ${suffix}`, fromHeader: "x", recipients: ["old@example.com"], resendId: `re-${suffix}-old`, status: "sent" });
    await db.emailMessage.updateMany({ where: { resendId: `re-${suffix}-old` }, data: { createdAt: new Date(Date.now() - 181 * 24 * 60 * 60 * 1000) } });
    expect(await purgeOldEmailLog()).toBeGreaterThanOrEqual(1);
    expect(await db.emailMessage.count({ where: { resendId: `re-${suffix}-old` } })).toBe(0);
    expect(await db.emailMessage.count({ where: { resendId: `re-${suffix}-1` } })).toBe(1);
  });

  it("shows an organization only its own emails, never another's or PubCommand's own", async () => {
    await recordEmail({ organizationId: ids.orgB, kind: "website_member", subject: `B only ${suffix}`, fromHeader: "x", recipients: ["b@example.com"], resendId: `re-${suffix}-2`, status: "sent" });
    await recordEmail({ organizationId: null, kind: "password_reset", subject: `Platform ${suffix}`, fromHeader: "x", recipients: ["p@example.com"], resendId: `re-${suffix}-3`, status: "sent" });
    const a = await listOrgEmails(ids.orgA, {});
    expect(a.map((row) => row.subject)).not.toContain(`B only ${suffix}`);
    expect(a.map((row) => row.subject)).not.toContain(`Platform ${suffix}`);
    const platform = await listAllEmails({ scope: "platform", search: `Platform ${suffix}` });
    expect(platform).toHaveLength(1);
    expect((await listAllEmails({ scope: "all", search: `B only ${suffix}` }))).toHaveLength(1);
  });
});
