import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rawPrisma } from "@pubcommand/db";
import { flattenStaffRoles, loadStaffRoles } from "./staff-roles";

/** Which memberships give Live Rooms chat roles, and which brand ids they cover. */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const S = randomBytes(4).toString("hex");
const db = rawPrisma();
const ids = { plan: "", user: "", orgs: [] as string[], brands: {} as Record<string, string> };

async function org(name: string, data: { suspendedAt?: Date; deletedAt?: Date } = {}) {
  const organization = await db.organization.create({ data: { name: `${name} ${S}`, slug: `lr-${name}-${S}`, planId: ids.plan, seatLimit: 5, ...data } });
  ids.orgs.push(organization.id);
  const role = await db.role.create({ data: { organizationId: organization.id, name: "Editor", slug: "editor" } });
  const brand = async (slug: string) => {
    const row = await db.brand.create({ data: { organizationId: organization.id, name: slug, slug } });
    ids.brands[`${name}.${slug}`] = row.id;
    return row.id;
  };
  return { id: organization.id, roleId: role.id, brand };
}

beforeAll(async () => {
  ids.plan = (await db.plan.create({ data: { key: `lr-${S}`, name: "Live Rooms", seatLimit: 5, monthlyPriceCents: 0 } })).id;
  ids.user = (await db.user.create({ data: { email: `staff-${S}@example.test`, name: "Staff" } })).id;

  // Whole organization: every brand.
  const whole = await org("whole");
  await whole.brand("a");
  await whole.brand("b");
  await db.membership.create({ data: { organizationId: whole.id, userId: ids.user, roleId: whole.roleId, chatroomRole: "host" } });

  // Tied to one brand: that brand only.
  const scoped = await org("scoped");
  const keep = await scoped.brand("keep");
  await scoped.brand("other");
  await db.membership.create({ data: { organizationId: scoped.id, userId: ids.user, roleId: scoped.roleId, brandId: keep, chatroomRole: "moderator", chatroomLabel: "Publisher" } });

  // Left out: role none, removed membership, suspended and deleted organizations.
  for (const [name, membership, extra] of [
    ["none", { chatroomRole: "none" }, {}],
    ["removed", { chatroomRole: "admin", status: "DISABLED" as const }, {}],
    ["suspended", { chatroomRole: "admin" }, { suspendedAt: new Date() }],
    ["deleted", { chatroomRole: "admin" }, { deletedAt: new Date() }],
  ] as const) {
    const skipped = await org(name, extra);
    await skipped.brand("x");
    await db.membership.create({ data: { organizationId: skipped.id, userId: ids.user, roleId: skipped.roleId, ...membership } });
  }
});

afterAll(async () => {
  if (ids.orgs.length) await db.organization.deleteMany({ where: { id: { in: ids.orgs } } });
  if (ids.user) await db.user.deleteMany({ where: { id: ids.user } });
  if (ids.plan) await db.plan.deleteMany({ where: { id: ids.plan } });
});

describe("loadStaffRoles", () => {
  it("covers every brand, or the membership's one brand, in live organizations only", async () => {
    const roles = flattenStaffRoles(await loadStaffRoles(ids.user));
    const key = (role: { brandRef: string; role: string }) => `${role.brandRef}:${role.role}`;
    expect(roles.map(key).sort()).toEqual(
      [
        { brandRef: ids.brands["whole.a"]!, role: "host" },
        { brandRef: ids.brands["whole.b"]!, role: "host" },
        { brandRef: ids.brands["scoped.keep"]!, role: "moderator" },
      ]
        .map(key)
        .sort(),
    );
  });

  it("sends the chat label with the role, and leaves it out when empty", async () => {
    const roles = flattenStaffRoles(await loadStaffRoles(ids.user));
    expect(roles.filter((role) => role.role === "moderator").every((role) => role.label === "Publisher")).toBe(true);
    expect(roles.filter((role) => role.role === "host").every((role) => !("label" in role))).toBe(true);
  });

  it("gives nothing to someone without a chat role", async () => {
    expect(await loadStaffRoles("00000000-0000-4000-8000-000000000000")).toEqual([]);
  });

  it("refuses an unknown chat role at the database", async () => {
    const [first] = ids.orgs;
    await expect(db.membership.updateMany({ where: { organizationId: first, userId: ids.user }, data: { chatroomRole: "owner" } })).rejects.toThrow();
  });
});
