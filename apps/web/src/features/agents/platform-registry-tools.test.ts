import { execSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { rawPrisma } from "@pubcommand/db";
import type { AgentContext } from "./context";
import { toolOffered } from "./tools";

/**
 * The registry tools for platform agents with admin changes: rename a publication (old name kept as an alias) and set
 * its pub code, rename a guru, add and edit a list, link, re-role and unlink a guru; refused without admin changes or a
 * reason; every change audited with the reason.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

vi.mock("../publications/brain-notes", async (importOriginal) => ({ ...(await importOriginal<Record<string, unknown>>()), scheduleRecordNotes: () => undefined }));

const { PLATFORM_REGISTRY_TOOLS } = await import("./platform-registry-tools");
const { ispyDb } = await import("../ispy/db");
const tool = (name: string) => PLATFORM_REGISTRY_TOOLS.find((t) => t.name === name)!;

const S = randomBytes(4).toString("hex");
const ids = { publisher: "", pub: "", guru: "", list: "", agentUser: randomUUID() };
const made = { pubs: [] as string[], brands: [] as string[], gurus: [] as string[], types: [] as string[] };
const ctx = (allowAdminActions: boolean, scope: "platform" | "organization" = "platform") =>
  ({ scope, allowAdminActions, level: allowAdminActions ? "platform_admin" : "platform_viewer", effects: allowAdminActions ? ["read", "write", "delete", "admin"] : ["read"], agent: { id: randomUUID(), name: "Registry agent", platform: "grok", userId: ids.agentUser, ownerUserId: "o" } }) as unknown as AgentContext;
const run = async (name: string, args: Record<string, unknown>) => (await tool(name).run(ctx(true), args)).data as Record<string, unknown>;

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
  await ispyDb(async (tx) => {
    ids.publisher = (await tx.ispyPublisher.create({ data: { name: `American Bull Hill ${S}`, type: "INTERNAL" } })).id;
    ids.pub = (await tx.ispyPublication.create({ data: { publisherId: ids.publisher, name: `ABH Daily ${S}`, code: `AB${S}`.toUpperCase() } })).id;
    ids.guru = (await tx.ispyGuru.create({ data: { name: `Guru ${S}`, publisherId: ids.publisher } })).id;
  });
});

afterAll(async () => {
  if (!ids.publisher) return;
  await ispyDb(async (tx) => {
    await tx.ispyGuruPublication.deleteMany({ where: { guruId: { in: [ids.guru, ...made.gurus] } } });
    await tx.ispyPublication.deleteMany({ where: { id: { in: made.pubs } } });
    await tx.ispyGuru.deleteMany({ where: { id: { in: made.gurus } } });
    await tx.ispyBrand.deleteMany({ where: { id: { in: made.brands } } });
    await tx.publicationType.deleteMany({ where: { key: { in: made.types } } });
    await tx.ispyList.deleteMany({ where: { publicationId: ids.pub } });
    await tx.ispyGuru.deleteMany({ where: { id: ids.guru } });
    await tx.ispyPublication.deleteMany({ where: { id: ids.pub } });
    await tx.ispyPublisher.deleteMany({ where: { id: ids.publisher } });
  });
});

describe("registry tools for platform agents", () => {
  it("are only for platform agents with admin changes, and need a reason", async () => {
    for (const t of PLATFORM_REGISTRY_TOOLS) {
      expect(toolOffered(ctx(false), t)).toBe(t.effect === "read");
      expect(toolOffered(ctx(true, "organization"), t)).toBe(false);
      expect(toolOffered(ctx(true), t)).toBe(true);
    }
    await expect(run("registry_update_publication", { publication_id: ids.pub, name: "x" })).rejects.toThrow(/reason/);
    await expect(run("registry_update_publication", { publication_id: "ABH", reason: "fix the name" })).rejects.toThrow(/id/);
  });

  it("renames a publication and sets its pub code, keeping the old name as an alias", async () => {
    await run("registry_update_publication", { publication_id: ids.pub, name: `American Bull Hill Daily ${S}`, pub_code: `ABD${S}`, type: "front_end", reason: "ABH rename" });
    const pub = await ispyDb((tx) => tx.ispyPublication.findUniqueOrThrow({ where: { id: ids.pub } }));
    expect(pub).toMatchObject({ name: `American Bull Hill Daily ${S}`, code: `ABD${S}`.toUpperCase(), funnel: "front_end" });
    expect(pub.aliases).toContain(`ABH Daily ${S}`);
    const audit = await rawPrisma().platformAuditLog.findFirst({ where: { action: "agents.admin.registry.publication_updated", targetId: ids.pub } });
    expect(audit?.metadata).toMatchObject({ reason: "ABH rename" });
    await run("registry_update_publisher", { publisher_id: ids.publisher, aliases: [`ABH ${S}`], reason: "ABH alias" });
    expect((await ispyDb((tx) => tx.ispyPublisher.findUniqueOrThrow({ where: { id: ids.publisher } }))).aliases).toEqual([`ABH ${S}`]);
  });

  it("renames a guru, adds and edits a list, and links, re-roles and unlinks a guru", async () => {
    await run("registry_update_guru", { guru_id: ids.guru, name: `Guru Renamed ${S}`, reason: "spelling" });
    expect((await ispyDb((tx) => tx.ispyGuru.findUniqueOrThrow({ where: { id: ids.guru } }))).aliases).toContain(`Guru ${S}`);

    const list = await run("registry_save_list", { publication_id: ids.pub, name: `ABH Editorial ${S}`, reason: "missing list" });
    await expect(run("registry_save_list", { publication_id: ids.pub, name: `abh editorial ${S}`, reason: "again" })).rejects.toThrow(/already exists/);
    await run("registry_save_list", { list_id: list.id, category: "PAID_EDITORIAL", reason: "it is paid" });
    expect(await ispyDb((tx) => tx.ispyList.findUniqueOrThrow({ where: { id: list.id as string } }))).toMatchObject({ name: `ABH Editorial ${S}`, category: "PAID_EDITORIAL" });

    await run("registry_link_guru", { guru_id: ids.guru, publication_id: ids.pub, reason: "editor of ABH" });
    await run("registry_link_guru", { guru_id: ids.guru, publication_id: ids.pub, role: "contributor", reason: "contributes only" });
    expect(await ispyDb((tx) => tx.ispyGuruPublication.findUniqueOrThrow({ where: { guruId_publicationId: { guruId: ids.guru, publicationId: ids.pub } } }))).toMatchObject({ role: "contributor", source: "staff" });
    await run("registry_unlink_guru", { guru_id: ids.guru, publication_id: ids.pub, reason: "wrong publication" });
    expect(await ispyDb((tx) => tx.ispyGuruPublication.count({ where: { guruId: ids.guru } }))).toBe(0);
    await expect(run("registry_unlink_guru", { guru_id: ids.guru, publication_id: ids.pub, reason: "again" })).rejects.toThrow(/not on that publication/);
  });
  it("creates a brand, a guru and a publication of any type, moves it to the brand, and retires and restores it", async () => {
    const brand = await run("registry_create_brand", { publisher_id: ids.publisher, name: `Paradigm Brand ${S}`, reason: "Paradigm rows" });
    made.brands.push(brand.id as string);
    await expect(run("registry_create_brand", { publisher_id: ids.publisher, name: `paradigm brand ${S}`, reason: "again" })).rejects.toThrow(/already/);
    const guru = await run("registry_create_guru", { name: `New Guru ${S}`, feed: "FINPUB", publisher_id: ids.publisher, reason: "Paradigm guru" });
    made.gurus.push(guru.id as string);

    const types = (await run("list_publication_types", {})).types as { key: string }[];
    expect(types.map((t) => t.key)).toEqual(expect.arrayContaining(["front_end", "back_end"]));
    const typed = await run("save_publication_type", { name: `Free ${S}`, graded_as: "none", reason: "free pubs" });
    made.types.push(typed.key as string);

    const pub = await run("registry_create_publication", { publisher_id: ids.publisher, name: `Daily Disruptor ${S}`, pub_code: `DD${S}`, type: typed.key, reason: "new free pub" });
    made.pubs.push(pub.id as string);
    await expect(run("registry_create_publication", { publisher_id: ids.publisher, name: `daily disruptor ${S}`, reason: "again" })).rejects.toThrow(/already/);
    await expect(run("registry_create_publication", { publisher_id: ids.publisher, name: `Other ${S}`, type: "no_such_type", reason: "bad type" })).rejects.toThrow();
    expect(await ispyDb((tx) => tx.ispyPublication.findUniqueOrThrow({ where: { id: pub.id as string } }))).toMatchObject({ funnel: typed.key, code: `DD${S}`.toUpperCase(), brandId: null });

    await run("registry_move_publication", { publication_id: pub.id, brand_id: brand.id, reason: "belongs to the brand" });
    expect((await ispyDb((tx) => tx.ispyPublication.findUniqueOrThrow({ where: { id: pub.id as string } }))).brandId).toBe(brand.id);
    await run("registry_update_publication", { publication_id: pub.id, type: "back_end", reason: "it is paid" });
    expect((await ispyDb((tx) => tx.ispyPublication.findUniqueOrThrow({ where: { id: pub.id as string } }))).funnel).toBe("back_end");

    const retired = await run("registry_retire_publication", { publication_id: pub.id, reason: "duplicate" });
    expect((await ispyDb((tx) => tx.ispyPublication.findUniqueOrThrow({ where: { id: pub.id as string } }))).deletedAt).not.toBeNull();
    await run("registry_restore", { undo_batch: retired.undo_batch, reason: "wrong one" });
    expect((await ispyDb((tx) => tx.ispyPublication.findUniqueOrThrow({ where: { id: pub.id as string } }))).deletedAt).toBeNull();

    await run("save_publication_type", { key: typed.key, archive: true, reason: "not needed" });
    expect(((await run("list_publication_types", {})).types as { key: string; archived: boolean }[]).find((t) => t.key === typed.key)?.archived).toBe(true);
  });
});
