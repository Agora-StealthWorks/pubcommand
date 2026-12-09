import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rawPrisma, tenantDb } from "@pubcommand/db";
import { hashPassword } from "@pubcommand/auth";
import { DELETE, GET, PATCH, POST } from "@/app/api/websites/v1/[...path]/route";
import { createApiKey } from "./api";
import { createSetPasswordLink } from "./members";

/**
 * Website API (v1) contract for the separately hosted site: members log in with a password,
 * the emailed link only sets one, and publications carry their category (never internal fields).
 */

process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const db = rawPrisma();
const suffix = randomBytes(4).toString("hex");
const ids = { plan: "", org: "", brand: "", site: "", member: "", pubPaid: "", pubFree: "", catPaid: "", catFree: "" };
let key = "";

const ctx = (path: string[]) => ({ params: Promise.resolve({ path }) });
function req(path: string, init: { method?: string; body?: unknown; session?: string | null } = {}) {
  const headers: Record<string, string> = { authorization: `Bearer ${key}`, "content-type": "application/json" };
  if (init.session) headers["x-member-session"] = init.session;
  return new Request(`http://api.local/api/websites/v1/${path}`, { method: init.method ?? "GET", headers, ...(init.body ? { body: JSON.stringify(init.body) } : {}) });
}
const get = async (path: string, session?: string | null) => GET(req(path, { session }), ctx(path.split("?")[0]!.split("/")));
const post = async (path: string, body: unknown, session?: string | null) => POST(req(path, { method: "POST", body, session }), ctx(path.split("/")));

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
  const plan = await db.plan.create({ data: { key: `wsapi-${suffix}`, name: "Website API test", seatLimit: 5, monthlyPriceCents: 0 } });
  const org = await db.organization.create({ data: { name: `WsApi ${suffix}`, slug: `wsapi-${suffix}`, planId: plan.id, seatLimit: 5 } });
  const brand = await db.brand.create({ data: { organizationId: org.id, name: "Liberty Letters", slug: `lib-${suffix}`, niche: "finance" } });
  Object.assign(ids, { plan: plan.id, org: org.id, brand: brand.id });
  const t = tenantDb(org.id);
  const catFree = await t.pubCategory.create({ data: { organizationId: org.id, brandId: brand.id, name: "Free newsletters", sortOrder: 10 } });
  const catPaid = await t.pubCategory.create({ data: { organizationId: org.id, brandId: brand.id, name: "Research services", sortOrder: 20 } });
  const pubPaid = await t.calendarPublication.create({
    data: {
      organizationId: org.id,
      brandId: brand.id,
      code: "EDGE",
      slug: "edge",
      name: "The Edge",
      tier: "Back-end",
      pubType: "Premium service",
      categoryId: catPaid.id,
      retailPrice: "$1,995/yr",
      salePrice: "$995 promo",
      pricingNotes: "Never below $995",
      offers: [{ label: "Annual", price: "$1,995", term: "per year" }],
      faq: [{ question: "How often?", answer: "Weekly." }, { question: "", answer: "dropped" }],
      sortOrder: 0,
    },
  });
  const pubFree = await t.calendarPublication.create({ data: { organizationId: org.id, brandId: brand.id, code: "DAILY", slug: "daily", name: "Daily Brief", tier: "Free", categoryId: catFree.id, sortOrder: 5 } });
  const site = await t.webSite.create({ data: { organizationId: org.id, brandId: brand.id, name: "Liberty Site", slug: `lib-${suffix}`, status: "live" } });
  const member = await t.webMember.create({ data: { organizationId: org.id, siteId: site.id, email: `reader-${suffix}@example.com`, name: "Ann" } });
  const product = await t.webProduct.create({ data: { organizationId: org.id, siteId: site.id, name: "Edge", publicationIds: [pubPaid.id], active: true } });
  await t.webEntitlement.create({ data: { organizationId: org.id, memberId: member.id, productId: product.id, status: "active", source: "manual" } });
  await t.webPost.create({
    data: { organizationId: org.id, siteId: site.id, kind: "post", title: "Locked", slug: "locked", bodyHtml: "<p>One</p><p>Two secret</p>", access: "members", publicationId: pubPaid.id, status: "published", publishedAt: new Date(Date.now() - 60_000), teaserBlocks: 1 },
  });
  await t.testimonial.create({ data: { organizationId: org.id, brandId: brand.id, publicationId: pubPaid.id, displayName: "Mark T.", quote: "Worth it.", contactEmail: "private@example.com", status: "approved" } });
  Object.assign(ids, { site: site.id, member: member.id, pubPaid: pubPaid.id, pubFree: pubFree.id, catPaid: catPaid.id, catFree: catFree.id });
  key = (await createApiKey(org.id, site.id)).key;
});

afterAll(async () => {
  if (ids.org) await db.organization.deleteMany({ where: { id: ids.org } });
  if (ids.plan) await db.plan.deleteMany({ where: { id: ids.plan } });
  await db.$disconnect();
});

describe("Website API v1: publications and categories", () => {
  it("lists publications in category order with their category, and the category list", async () => {
    const body = (await (await get("site")).json()) as { publications: Record<string, unknown>[]; categories: unknown[] };
    expect(body.categories).toEqual([
      { id: ids.catFree, name: "Free newsletters", order: 10 },
      { id: ids.catPaid, name: "Research services", order: 20 },
    ]);
    expect(body.publications.map((p) => p.code)).toEqual(["DAILY", "EDGE"]);
    const edge = body.publications[1]!;
    expect(edge.category).toEqual({ id: ids.catPaid, name: "Research services", order: 20 });
    expect(edge.free).toBe(false);
    // Internal-only classifications never reach a website.
    expect(edge).not.toHaveProperty("tier");
    expect(edge).not.toHaveProperty("pubType");
    expect(JSON.stringify(body)).not.toContain("Back-end");
    expect(edge.pricing).toEqual({ retail: "$1,995/yr", lifetime: null, offers: [{ label: "Annual", price: "$1,995", term: "per year" }] });
    expect(edge.faq).toEqual([{ question: "How often?", answer: "Weekly." }]);
    // Internal pricing never leaves PubCommand.
    expect(JSON.stringify(body)).not.toContain("$995 promo");
    expect(JSON.stringify(body)).not.toContain("Never below");
  });

  it("serves approved testimonials without contact details", async () => {
    const body = (await (await get(`testimonials?publication=${ids.pubPaid}`)).json()) as { testimonials: Record<string, unknown>[]; total: number };
    expect(body.total).toBe(1);
    expect(body.testimonials[0]).toMatchObject({ displayName: "Mark T.", quote: "Worth it." });
    expect(JSON.stringify(body)).not.toContain("private@example.com");
  });
});

describe("Website API v1: members log in with a password", () => {
  let linkSession = "";

  it("auth/link answers the same for unknown emails", async () => {
    expect(await (await post("auth/link", { email: "nobody@example.com" })).json()).toEqual({ ok: true });
    expect(await (await post("auth/link", { email: `reader-${suffix}@example.com` })).json()).toEqual({ ok: true });
  });

  it("auth/verify opens a set-password session that reads as signed out", async () => {
    const link = await createSetPasswordLink(ids.org, ids.member, "https://site.example");
    const token = new URL(link).searchParams.get("token")!;
    const res = await post("auth/verify", { token });
    const body = (await res.json()) as { session: string; mustSetPassword: boolean; purpose: string; maxAge: number };
    expect(body).toMatchObject({ mustSetPassword: true, purpose: "set-password" });
    expect(body.maxAge).toBeLessThanOrEqual(60 * 60);
    linkSession = body.session;
    // A link works once.
    expect((await post("auth/verify", { token })).status).toBe(401);
    // Paying member, but no password yet: members-only text stays locked.
    const postBody = (await (await get("posts/locked", linkSession)).json()) as { access: { allowed: boolean }; post: { html: string } };
    expect(postBody.access.allowed).toBe(false);
    expect(postBody.post.html).not.toContain("secret");
    const me = (await (await get("me", linkSession)).json()) as { member: { mustSetPassword: boolean; hasPassword: boolean } };
    expect(me.member).toMatchObject({ mustSetPassword: true, hasPassword: false });
  });

  it("auth/set-password sets it, then auth/password logs in and unlocks content", async () => {
    expect((await post("auth/set-password", { password: "short" }, linkSession)).status).toBe(400);
    const set = (await (await post("auth/set-password", { password: "correct horse battery" }, linkSession)).json()) as { ok: boolean; maxAge: number };
    expect(set.ok).toBe(true);
    expect(set.maxAge).toBeGreaterThan(60 * 60 * 24);
    expect((await post("auth/password", { email: `reader-${suffix}@example.com`, password: "wrong password!!" })).status).toBe(401);
    const login = (await (await post("auth/password", { email: `reader-${suffix}@example.com`, password: "correct horse battery" })).json()) as { session: string };
    expect(login.session).toBeTruthy();
    const postBody = (await (await get("posts/locked", login.session)).json()) as { access: { allowed: boolean }; post: { html: string } };
    expect(postBody.access.allowed).toBe(true);
    expect(postBody.post.html).toContain("secret");
    const me = (await (await get("me", login.session)).json()) as { member: { mustSetPassword: boolean } };
    expect(me.member.mustSetPassword).toBe(false);
  });

  it("changing a password from a normal session needs the current one", async () => {
    const login = (await (await post("auth/password", { email: `reader-${suffix}@example.com`, password: "correct horse battery" })).json()) as { session: string };
    const wrong = await post("auth/set-password", { password: "another long pass", currentPassword: "nope" }, login.session);
    expect(wrong.status).toBe(400);
    const ok = await post("auth/set-password", { password: "another long pass", currentPassword: "correct horse battery" }, login.session);
    expect(ok.status).toBe(200);
  });

  it("a member's stored hash from staff still logs in (admin set password)", async () => {
    await tenantDb(ids.org).webMember.updateMany({ where: { id: ids.member }, data: { passwordHash: await hashPassword("staff chose this one") } });
    expect((await post("auth/password", { email: `reader-${suffix}@example.com`, password: "staff chose this one" })).status).toBe(200);
  });
});

describe("Website API v1: auth/signup (free sign-up as a member)", () => {
  type Signup = { memberId: string; created: boolean; session: string | null; maxAge: number | null; mustSetPassword: boolean; signIn: string | null; signups: string[] };
  const email = () => `webinar-${suffix}@example.com`;

  it("creates one member, records free newsletters and opens a no-password session", async () => {
    const res = await post("auth/signup", { email: email().toUpperCase(), firstName: "Bea", publicationIds: [ids.pubFree], source: "webinar:room-1" });
    expect(res.status).toBe(200);
    const body = (await res.json()) as Signup;
    expect(body).toMatchObject({ created: true, mustSetPassword: true, signIn: null, signups: [ids.pubFree] });
    expect(body.session).toBeTruthy();
    const me = (await (await get("me", body.session)).json()) as { member: { id: string; name: string; mustSetPassword: boolean; signups: string[] } };
    expect(me.member).toMatchObject({ id: body.memberId, name: "Bea", mustSetPassword: true, signups: [ids.pubFree] });
    // No password: members-only text stays locked.
    expect(((await (await get("posts/locked", body.session)).json()) as { access: { allowed: boolean } }).access.allowed).toBe(false);
    const signup = await tenantDb(ids.org).webSignup.findFirst({ where: { siteId: ids.site, email: email() } });
    expect(signup).toMatchObject({ memberId: body.memberId, publicationId: ids.pubFree, source: "webinar:room-1" });
    const audit = await tenantDb(ids.org).auditLog.findFirst({ where: { action: "websites.member.signed_up", targetId: body.memberId } });
    expect(audit?.targetType).toBe("web_member");
    expect(JSON.stringify(audit?.metadata)).not.toContain(email());
  });

  it("is idempotent by email: the same member, never a duplicate, and the name is kept", async () => {
    const again = (await (await post("auth/signup", { email: email(), firstName: "Other" })).json()) as Signup;
    expect(again.created).toBe(false);
    expect(again.session).toBeTruthy();
    expect(await tenantDb(ids.org).webMember.count({ where: { siteId: ids.site, email: email() } })).toBe(1);
    expect((await tenantDb(ids.org).webMember.findFirst({ where: { siteId: ids.site, email: email() } }))?.name).toBe("Bea");
  });

  it("a signup session cannot set a password, and dies once the member pays or sets one", async () => {
    const first = (await (await post("auth/signup", { email: email(), firstName: "Bea" })).json()) as Signup;
    // No email proof: the password needs the emailed link.
    expect((await post("auth/set-password", { password: "webinar horse battery" }, first.session)).status).toBe(400);
    // Paid access granted later: the old signup session no longer reads as the member.
    const t = tenantDb(ids.org);
    const product = await t.webProduct.findFirst({ where: { siteId: ids.site } });
    const ent = await t.webEntitlement.create({ data: { organizationId: ids.org, memberId: first.memberId, productId: product!.id, status: "active", source: "manual" } });
    expect(((await (await get("me", first.session)).json()) as { member: unknown }).member).toBeNull();
    const paid = (await (await post("auth/signup", { email: email(), firstName: "Bea" })).json()) as Signup;
    expect(paid).toMatchObject({ memberId: first.memberId, session: null, signIn: "link" });
    await t.webEntitlement.deleteMany({ where: { id: ent.id } });
    // With a password: never a session from an email alone.
    await t.webMember.updateMany({ where: { id: first.memberId }, data: { passwordHash: await hashPassword("webinar horse battery") } });
    expect(((await (await get("me", first.session)).json()) as { member: unknown }).member).toBeNull();
    const after = (await (await post("auth/signup", { email: email(), firstName: "Bea" })).json()) as Signup;
    expect(after).toMatchObject({ memberId: first.memberId, created: false, session: null, signIn: "password", mustSetPassword: false });
  });

  it("keeps only the newest few signup sessions per member", async () => {
    const many = `many-${suffix}@example.com`;
    let memberId = "";
    for (let i = 0; i < 7; i++) memberId = ((await (await post("auth/signup", { email: many, firstName: "M" })).json()) as Signup).memberId;
    expect(await tenantDb(ids.org).webMemberSession.count({ where: { memberId, method: "signup" } })).toBe(5);
  });

  it("refuses a disabled member and a site that is not live, and keeps emails out of audit metadata", async () => {
    const t = tenantDb(ids.org);
    const off = `off-${suffix}@example.com`;
    await t.webMember.create({ data: { organizationId: ids.org, siteId: ids.site, email: off, status: "disabled" } });
    expect((await post("auth/signup", { email: off, firstName: "O" })).status).toBe(403);
    const tagged = (await (await post("auth/signup", { email: `tag-${suffix}@example.com`, firstName: "T", source: `webinar:${off}` })).json()) as Signup;
    const audit = await t.auditLog.findFirst({ where: { targetId: tagged.memberId } });
    expect(JSON.stringify(audit?.metadata)).not.toContain("@");
    await t.webSite.updateMany({ where: { id: ids.site }, data: { status: "draft" } });
    try {
      expect((await post("auth/signup", { email: `draft-${suffix}@example.com`, firstName: "D" })).status).toBe(409);
    } finally {
      await t.webSite.updateMany({ where: { id: ids.site }, data: { status: "live" } });
    }
  });

  it("never opens a session for a member with paid access", async () => {
    const body = (await (await post("auth/signup", { email: `reader-${suffix}@example.com`, firstName: "X" })).json()) as Signup;
    expect(body).toMatchObject({ memberId: ids.member, created: false, session: null });
    expect(body.signIn).not.toBeNull();
  });

  it("checks input and rate-limits per email", async () => {
    expect((await post("auth/signup", { email: "not-an-email", firstName: "X" })).status).toBe(400);
    expect((await post("auth/signup", { email: `x-${suffix}@example.com`, publicationIds: [ids.pubPaid] })).status).toBe(400);
    const limited = `limit-${suffix}@example.com`;
    for (let i = 0; i < 10; i++) expect((await post("auth/signup", { email: limited, firstName: "L" })).status).toBe(200);
    expect((await post("auth/signup", { email: limited, firstName: "L" })).status).toBe(429);
  });
});

describe("member chat profile (server to server, site key)", () => {
  const patch = async (path: string, body: unknown) => PATCH(req(path, { method: "PATCH", body }), ctx(path.split("/")));
  const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

  it("reads, renames once a day, refuses reserved names, and sets and removes a picture", async () => {
    const member = await tenantDb(ids.org).webMember.create({ data: { organizationId: ids.org, siteId: ids.site, email: `chat-${suffix}@example.com`, name: "Jane van Dyke" } });
    const read = await (await get(`members/${member.id}/profile`)).json();
    expect(read).toMatchObject({ id: member.id, firstName: "Jane", lastName: "van Dyke", displayName: "", avatarUrl: null, avatarColor: null });

    expect((await patch(`members/${member.id}/profile`, { displayName: "Liberty Letters Fan" })).status).toBe(400);
    expect(await (await patch(`members/${member.id}/profile`, { displayName: "Head Moderator" })).json()).toEqual({ error: "display_name_reserved" });
    // No display name means rooms show "First L.", so a staff-sounding first name is refused too.
    expect(await (await patch(`members/${member.id}/profile`, { firstName: "Moderator" })).json()).toEqual({ error: "display_name_reserved" });
    const saved = await patch(`members/${member.id}/profile`, { displayName: "JaneTrades", avatarColor: "#AA3300", lastName: "Doe" });
    expect(saved.status).toBe(200);
    expect(await saved.json()).toMatchObject({ displayName: "JaneTrades", avatarColor: "#aa3300", name: "Jane Doe", lastName: "Doe" });
    const wait = await patch(`members/${member.id}/profile`, { displayName: "Jane Again" });
    expect(wait.status).toBe(429);
    expect((await wait.json()).retryAt).toBeTruthy();

    const form = new FormData();
    form.append("file", new File([PNG], "me.png", { type: "image/png" }));
    const up = await POST(new Request(`http://api.local/api/websites/v1/members/${member.id}/avatar`, { method: "POST", headers: { authorization: `Bearer ${key}` }, body: form }), ctx(["members", member.id, "avatar"]));
    expect(up.status).toBe(200);
    const { avatarUrl } = await up.json();
    expect(avatarUrl).toMatch(/^https?:\/\/.+\/media\/[0-9a-f-]{36}/);
    const bad = new FormData();
    bad.append("file", new File([Uint8Array.from([1, 2, 3, 4])], "x.png", { type: "image/png" }));
    expect((await POST(new Request(`http://api.local/api/websites/v1/members/${member.id}/avatar`, { method: "POST", headers: { authorization: `Bearer ${key}` }, body: bad }), ctx(["members", member.id, "avatar"]))).status).toBe(400);

    const del = await DELETE(new Request(`http://api.local/api/websites/v1/members/${member.id}/avatar`, { method: "DELETE", headers: { authorization: `Bearer ${key}` } }), ctx(["members", member.id, "avatar"]));
    expect(del.status).toBe(200);
    expect((await (await get(`members/${member.id}/profile`)).json()).avatarUrl).toBeNull();
    expect(await tenantDb(ids.org).webAsset.count({ where: { siteId: ids.site, filename: { startsWith: "member-avatar" } } })).toBe(0);

    const audits = await db.auditLog.findMany({ where: { organizationId: ids.org, targetId: member.id } });
    expect(audits.map((row) => row.action)).toEqual(expect.arrayContaining(["websites.member.profile_updated", "websites.member.avatar_set", "websites.member.avatar_removed"]));
    expect(JSON.stringify(audits.map((row) => row.metadata))).not.toContain("@example.com");

    const site = await (await get("site")).json();
    expect(site.accountUrl).toMatch(/\/my\/account$/);
    expect((await get(`members/00000000-0000-0000-0000-000000000000/profile`)).status).toBe(404);
  });
});
