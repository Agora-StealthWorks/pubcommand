import { execSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { rawPrisma, tenantDb } from "@pubcommand/db";
import type { AgentContext } from "./context";
import { ToolError } from "./tool-kit";
import { toolOffered } from "./tools";

/**
 * registry_merge_publishers against the local database: admin-only; the dry run reports what would move and changes
 * nothing; the merge soft-deletes the loser, keeps its name as an alias, moves its brands, publications, lists, gurus and
 * promos (publisher_ref_id), audits with the reason and schedules Brain notes.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const scheduleRecordNotes = vi.fn();
vi.mock("../publications/brain-notes", async (importOriginal) => ({ ...(await importOriginal<Record<string, unknown>>()), scheduleRecordNotes: (...a: unknown[]) => scheduleRecordNotes(...a) }));

const { REGISTRY_MERGE_TOOLS } = await import("./registry-merge-tool");
const { ispyDb } = await import("../ispy/db");
const tool = REGISTRY_MERGE_TOOLS.find((t) => t.name === "registry_merge_publishers")!;

const S = randomBytes(4).toString("hex");
const db = rawPrisma();
const ids = { org: "", plan: "", brand: "", keep: "", dup: "", pub: "", list: "", guru: "", ibrand: "", promo: "", agentUser: "" };
const ctx = (allowAdminActions: boolean, scope: "platform" | "organization" = "platform") =>
  ({ scope, allowAdminActions, level: allowAdminActions ? "platform_admin" : "platform_viewer", effects: allowAdminActions ? ["read", "write", "delete", "admin"] : ["read"], agent: { id: "a", name: "Merge agent", platform: "claude", userId: ids.agentUser, ownerUserId: "o" } }) as unknown as AgentContext;

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
  const plan = await db.plan.create({ data: { key: `rm-${S}`, name: "Registry merge test", seatLimit: 5, monthlyPriceCents: 0 } });
  const org = await db.organization.create({ data: { name: `Banyan ${S}`, slug: `rm-${S}`, planId: plan.id, seatLimit: 5 } });
  const brand = await db.brand.create({ data: { organizationId: org.id, name: "Banyan", slug: `rm-${S}`, niche: "finance" } });
  // The platform audit log is append-only: the agent's id is a fresh uuid (actor ids are not foreign keys).
  Object.assign(ids, { org: org.id, plan: plan.id, brand: brand.id, agentUser: randomUUID() });
  await ispyDb(async (tx) => {
    ids.keep = (await tx.ispyPublisher.create({ data: { name: `Banyan Hill Publishing ${S}`, type: "INTERNAL", linkedOrganizationId: org.id } })).id;
    ids.dup = (await tx.ispyPublisher.create({ data: { name: `Banyan Hill ${S}`, aliases: [`BH ${S}`], type: "INTERNAL", linkedOrganizationId: org.id } })).id;
    ids.ibrand = (await tx.ispyBrand.create({ data: { publisherId: ids.dup, name: `Banyan Edge ${S}` } })).id;
    ids.pub = (await tx.ispyPublication.create({ data: { publisherId: ids.dup, brandId: ids.ibrand, name: `Strategic Fortunes ${S}` } })).id;
    ids.list = (await tx.ispyList.create({ data: { publisherId: ids.dup, publicationId: ids.pub, name: `SF Editorial ${S}` } })).id;
    ids.guru = (await tx.ispyGuru.create({ data: { name: `Guru ${S}`, publisherId: ids.dup } })).id;
  });
  ids.promo = (await tenantDb(org.id).promo.create({ data: { organizationId: org.id, brandId: brand.id, title: "Banyan promo", inputType: "text", sourceText: "x", publisherRefId: ids.dup, publicationRefId: ids.pub } })).id;
});

afterAll(async () => {
  await db.organization.deleteMany({ where: { id: ids.org } });
  await db.plan.deleteMany({ where: { id: ids.plan } });
  await ispyDb(async (tx) => {
    await tx.ispyGuru.deleteMany({ where: { id: ids.guru } });
    await tx.ispyList.deleteMany({ where: { id: ids.list } });
    await tx.ispyPublication.deleteMany({ where: { id: ids.pub } });
    await tx.ispyBrand.deleteMany({ where: { id: ids.ibrand } });
    await tx.ispyPublisher.deleteMany({ where: { id: { in: [ids.keep, ids.dup] } } });
  });
});

beforeEach(() => scheduleRecordNotes.mockReset());

describe("registry_merge_publishers", () => {
  it("is only for platform agents that can make admin changes", async () => {
    expect(tool.effect).not.toBe("read");
    expect(toolOffered(ctx(false), tool)).toBe(false);
    expect(toolOffered(ctx(true, "organization"), tool)).toBe(false);
    expect(toolOffered(ctx(true), tool)).toBe(true);
    await expect(tool.run(ctx(false), { from_publisher_id: ids.dup, into_publisher_id: ids.keep, reason: "duplicate", dry_run: true })).rejects.toBeInstanceOf(ToolError);
    await expect(tool.run(ctx(true), { from_publisher_id: ids.dup, into_publisher_id: ids.keep })).rejects.toThrow(/reason/);
    await expect(tool.run(ctx(true), { from_name: `Nobody ${S}`, into_publisher_id: ids.keep, reason: "duplicate" })).rejects.toThrow(/No live publisher/);
  });

  it("dry run (by name and alias) reports what would move and changes nothing", async () => {
    const out = (await tool.run(ctx(true), { from_name: `bh ${S}`, into_name: `Banyan Hill Publishing ${S}`, reason: "Reporting uses Banyan Hill Publishing" })).data as {
      dry_run: boolean;
      plan: { from: { id: string }; into: { id: string }; aliasesAdded: string[]; brands: { moved: number }; publications: number; lists: number; gurus: number; promos: number };
    };
    expect(out.dry_run).toBe(true);
    expect(out.plan).toMatchObject({ from: { id: ids.dup }, into: { id: ids.keep }, brands: { moved: 1 }, publications: 1, lists: 1, gurus: 1, promos: 1 });
    expect(out.plan.aliasesAdded).toEqual([`Banyan Hill ${S}`, `BH ${S}`]);
    const dup = await ispyDb((tx) => tx.ispyPublisher.findUniqueOrThrow({ where: { id: ids.dup } }));
    expect(dup.deletedAt).toBeNull();
    expect((await tenantDb(ids.org).promo.findUniqueOrThrow({ where: { id: ids.promo } })).publisherRefId).toBe(ids.dup);
    expect(scheduleRecordNotes).not.toHaveBeenCalled();
  });

  it("merges: soft-deletes the loser, keeps its name as an alias, moves everything and audits", async () => {
    const out = (await tool.run(ctx(true), { from_publisher_id: ids.dup, into_publisher_id: ids.keep, reason: "Reporting uses Banyan Hill Publishing", dry_run: false })).data as { merged: boolean; moved: { promos: number; gurus: number } };
    expect(out).toMatchObject({ merged: true, moved: { promos: 1, gurus: 1 } });
    const [dup, keep, guru, pub, list, brand] = await ispyDb((tx) =>
      Promise.all([
        tx.ispyPublisher.findUnique({ where: { id: ids.dup } }),
        tx.ispyPublisher.findUniqueOrThrow({ where: { id: ids.keep } }),
        tx.ispyGuru.findUniqueOrThrow({ where: { id: ids.guru } }),
        tx.ispyPublication.findUniqueOrThrow({ where: { id: ids.pub } }),
        tx.ispyList.findUniqueOrThrow({ where: { id: ids.list } }),
        tx.ispyBrand.findUniqueOrThrow({ where: { id: ids.ibrand } }),
      ]),
    );
    // Soft delete: the row is still there.
    expect(dup?.deletedAt).not.toBeNull();
    expect(new Set(keep.aliases)).toEqual(new Set([`Banyan Hill ${S}`, `BH ${S}`]));
    expect(guru.publisherId).toBe(ids.keep);
    expect(pub.publisherId).toBe(ids.keep);
    expect(list.publisherId).toBe(ids.keep);
    expect(brand.publisherId).toBe(ids.keep);
    const promo = await tenantDb(ids.org).promo.findUniqueOrThrow({ where: { id: ids.promo } });
    expect(promo).toMatchObject({ publisherRefId: ids.keep, publicationRefId: ids.pub });
    const audit = await db.platformAuditLog.findFirst({ where: { action: "ispy.publisher.merged", targetId: ids.dup } });
    expect(audit?.metadata).toMatchObject({ into: ids.keep, why: "agent", reason: "Reporting uses Banyan Hill Publishing", moved: { promos: 1, gurus: 1 } });
    expect(scheduleRecordNotes.mock.calls).toEqual([["ispy_publisher", ids.keep], ["ispy_publisher", ids.dup]]);
    // The loser is gone from lookups: a second merge is refused.
    await expect(tool.run(ctx(true), { from_publisher_id: ids.dup, into_publisher_id: ids.keep, reason: "again please", dry_run: false })).rejects.toThrow(/No live publisher/);
  });
});
