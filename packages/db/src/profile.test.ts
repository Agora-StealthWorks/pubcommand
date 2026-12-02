import { randomBytes } from "node:crypto";
import { execSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { loadOwnProfile, loadUserBadge, readAvatar, removeOwnAvatar, setOwnAvatar, setOwnTheme, updateOwnProfile } from "./profile";
import { provisionOrganization } from "./provision";

const databaseUrl = process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";
process.env.DATABASE_URL = databaseUrl;

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);

describe("own profile", () => {
  const db = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  const suffix = randomBytes(4).toString("hex");
  const email = (name: string) => `profile-${name}-${suffix}@example.com`;
  const ids: Record<string, string> = {};
  const orgIds: string[] = [];
  let planId = "";

  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", {
      cwd: new URL("..", import.meta.url).pathname,
      env: process.env,
      stdio: "inherit",
    });
    const plan = await db.plan.create({
      data: { key: `profile-${suffix}`, name: "Profile", seatLimit: 9, brandLimit: 2, workspaceLimit: 2, monthlyPriceCents: 0 },
    });
    planId = plan.id;
    const creator = await db.user.create({ data: { email: email("creator") } });
    ids.creator = creator.id;
    for (const name of ["one", "two"]) {
      const org = await provisionOrganization({
        name: `Profile ${name}`,
        slug: `profile-${name}-${suffix}`,
        planId,
        adminEmail: email(name === "one" ? "member" : "other"),
        actorId: creator.id,
        actorEmail: email("creator"),
        permissionKeys: ["settings.manage"],
      });
      orgIds.push(org.organizationId);
      ids[name === "one" ? "member" : "other"] = org.userId;
    }
    // The first admin starts as invited; profiles count active memberships only.
    await db.membership.updateMany({ where: { organizationId: { in: orgIds } }, data: { status: "ACTIVE" } });
  });

  afterAll(async () => {
    await db.organization.deleteMany({ where: { id: { in: orgIds } } });
    await db.user.deleteMany({ where: { id: { in: Object.values(ids) } } });
    if (planId) await db.plan.deleteMany({ where: { id: planId } });
    await db.$disconnect();
  });

  it("saves name, position, primary organization and socials, and audits field names only", async () => {
    const changed = await updateOwnProfile({
      userId: ids.member!,
      name: "  Pat   Writer ",
      position: "Senior Copywriter",
      primaryOrganizationId: orgIds[0]!,
      socials: { x: "@patwrites", website: "pat.example.com", linkedin: "" },
    });
    expect(changed).toEqual(expect.arrayContaining(["name", "position", "primaryOrganization", "socials.x", "socials.website"]));
    const profile = await loadOwnProfile(ids.member!);
    expect(profile).toMatchObject({
      name: "Pat Writer",
      position: "Senior Copywriter",
      primaryOrganizationId: orgIds[0],
      socials: { x: "https://x.com/patwrites", website: "https://pat.example.com/" },
      avatarVersion: null,
    });
    expect(profile?.organizations.map((org) => org.id)).toEqual([orgIds[0]]);
    const orgAudit = await db.auditLog.findFirstOrThrow({ where: { organizationId: orgIds[0], targetId: ids.member!, action: "account.profile.updated" } });
    expect(JSON.stringify(orgAudit.metadata)).not.toContain("patwrites");
    expect(JSON.stringify(orgAudit.metadata)).not.toContain("Pat Writer");
    // Saving the same values again changes nothing.
    expect(
      await updateOwnProfile({ userId: ids.member!, name: "Pat Writer", position: "Senior Copywriter", primaryOrganizationId: orgIds[0]!, socials: { x: "https://x.com/patwrites", website: "https://pat.example.com/" } }),
    ).toEqual([]);
  });

  it("refuses an organization the person is not in, and bad links", async () => {
    await expect(updateOwnProfile({ userId: ids.member!, name: "", position: "", primaryOrganizationId: orgIds[1]!, socials: {} })).rejects.toThrow(/your organizations/);
    await expect(updateOwnProfile({ userId: ids.member!, name: "", position: "", primaryOrganizationId: "", socials: { facebook: "https://evil.example.com" } })).rejects.toThrow(/Facebook/);
  });

  it("drops the primary organization when the membership ends", async () => {
    await db.user.update({ where: { id: ids.other! }, data: { primaryOrganizationId: orgIds[0]! } });
    expect((await loadOwnProfile(ids.other!))?.primaryOrganizationId).toBeNull();
  });

  it("stores, serves and removes the picture", async () => {
    await expect(setOwnAvatar({ userId: ids.member!, bytes: new TextEncoder().encode("<svg/>") })).rejects.toThrow(/PNG/);
    await setOwnAvatar({ userId: ids.member!, bytes: PNG });
    const avatar = await readAvatar(ids.member!);
    expect(avatar?.mime).toBe("image/png");
    expect(Array.from(avatar!.data)).toEqual(Array.from(PNG));
    expect((await loadUserBadge(ids.member!))?.avatarVersion).toBe(avatar!.updatedAt.getTime());
    expect(await removeOwnAvatar(ids.member!)).toBe(true);
    expect(await readAvatar(ids.member!)).toBeNull();
    expect(await removeOwnAvatar(ids.member!)).toBe(false);
    const actions = (await db.platformAuditLog.findMany({ where: { targetId: ids.member! }, select: { action: true } })).map((row) => row.action);
    expect(actions).toEqual(expect.arrayContaining(["account.avatar.uploaded", "account.avatar.removed"]));
  });

  it("saves the light or dark theme, shows it on the badge, and audits changes only", async () => {
    expect((await loadUserBadge(ids.member!))?.theme).toBe("light");
    expect(await setOwnTheme({ userId: ids.member!, theme: "dark" })).toBe(true);
    expect((await loadUserBadge(ids.member!))?.theme).toBe("dark");
    expect(await setOwnTheme({ userId: ids.member!, theme: "dark" })).toBe(false);
    expect(await setOwnTheme({ userId: ids.member!, theme: "light" })).toBe(true);
    expect((await db.user.findUniqueOrThrow({ where: { id: ids.member! } })).theme).toBeNull();
    const actions = (await db.platformAuditLog.findMany({ where: { targetId: ids.member!, action: "account.theme.updated" } })).length;
    const orgActions = (await db.auditLog.findMany({ where: { targetId: ids.member!, action: "account.theme.updated" } })).length;
    expect(actions + orgActions).toBeGreaterThanOrEqual(2);
  });
});
