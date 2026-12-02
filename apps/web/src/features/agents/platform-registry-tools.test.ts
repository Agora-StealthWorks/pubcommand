import { execSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { rawPrisma } from "@pubcommand/db";
import type { AgentContext } from "./context";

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
const ctx = (allowAdminActions: boolean, scope: "platform" | "organization" = "platform") =>
  ({ scope, allowAdminActions, agent: { id: randomUUID(), name: "Registry agent", platform: "grok", userId: ids.agentUser, ownerUserId: "o" } }) as unknown as AgentContext;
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
    await tx.ispyGuruPublication.deleteMany({ where: { guruId: ids.guru } });
    await tx.ispyList.deleteMany({ where: { publicationId: ids.pub } });
    await tx.ispyGuru.deleteMany({ where: { id: ids.guru } });
    await tx.ispyPublication.deleteMany({ where: { id: ids.pub } });
    await tx.ispyPublisher.deleteMany({ where: { id: ids.publisher } });
  });
});

describe("registry tools for platform agents", () => {
  it("are only for platform agents with admin changes, and need a reason", async () => {
    for (const t of PLATFORM_REGISTRY_TOOLS) {
      expect(t.available(ctx(false))).toBe(false);
      expect(t.available(ctx(true, "organization"))).toBe(false);
      expect(t.available(ctx(true))).toBe(true);
    }
    await expect(run("registry_update_publication", { publication_id: ids.pub, name: "x" })).rejects.toThrow(/reason/);
    await expect(run("registry_update_publication", { publication_id: "ABH", reason: "fix the name" })).rejects.toThrow(/id/);
  });

  it("renames a publication and sets its pub code, keeping the old name as an alias", async () => {
    await run("registry_update_publication", { publication_id: ids.pub, name: `American Bull Hill Daily ${S}`, pub_code: `ABD${S}`, funnel: "front_end", reason: "ABH rename" });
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
});
