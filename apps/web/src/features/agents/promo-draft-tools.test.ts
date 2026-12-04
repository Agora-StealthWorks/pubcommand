import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { rawPrisma } from "@pubcommand/db";
import type { AgentContext } from "./context";

/**
 * Promo draft tools against the local database: an agent reads a project's drafts only for a person on the project
 * (or once the copy has opened), never through View promo drafts; analyze and Go Live need editorial.write; moving a
 * draft promo to the launch stage through calendar_update is refused in favour of promo_go_live.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const pending: (() => unknown)[] = [];
vi.mock("next/server", () => ({ after: (fn: () => unknown) => pending.push(fn) }));
vi.mock("../main-brain/learn", () => ({ learnUp: async () => undefined }));

const { PROMO_DRAFT_TOOLS } = await import("./promo-draft-tools");
const { CALENDAR_TOOLS } = await import("./calendar-tools");
const { createProject } = await import("../promo-projects/records");
const { addDraft } = await import("../promo-projects/drafts");
const { loadProject } = await import("../promo-projects/data");

const suffix = randomBytes(4).toString("hex");
const db = rawPrisma();
const ids = { plan: "", org: "", brand: "", owner: "", teammate: "", agentUser: "", project: "", promo: "", draft: "" };
const tool = (name: string) => [...PROMO_DRAFT_TOOLS, ...CALENDAR_TOOLS].find((t) => t.name === name)!;
const PERMISSION_MODULES = { "editorial.read": "editorial", "editorial.write": "editorial", "editorial.drafts.view_all": "editorial" };

function ctx(ownerUserId: string, permissions: string[]): AgentContext {
  return {
    scope: "organization",
    level: "custom",
    effects: ["read", "write", "delete", "admin"],
    accessFromRole: true,
    organization: { id: ids.org, slug: `pdt-${suffix}`, name: "PDT" },
    origin: "http://localhost:3000",
    host: "localhost:3000",
    agent: { id: "agent", name: "Writer's agent", platform: "claude", userId: ids.agentUser, ownerUserId },
    tokenId: "token",
    brands: [{ id: ids.brand, name: "Drafts brand", slug: `pdt-b-${suffix}` }],
    subject: {
      userId: ids.agentUser,
      organizationId: ids.org,
      roleId: "role",
      membershipBrandId: null,
      membershipWorkspaceId: null,
      grants: permissions.map((permission) => ({ permission, effect: "allow" as const, brandId: null, workspaceId: null, roleId: "role" })),
      exclusions: [],
      entitledModuleIds: ["editorial"],
      permissionModules: PERMISSION_MODULES,
    },
  };
}

const RW = ["editorial.read", "editorial.write"];

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
  ids.plan = (await db.plan.create({ data: { key: `pdt-${suffix}`, name: "Draft tools test", seatLimit: 5, monthlyPriceCents: 0 } })).id;
  ids.org = (await db.organization.create({ data: { name: `PDT ${suffix}`, slug: `pdt-${suffix}`, planId: ids.plan, seatLimit: 5 } })).id;
  ids.brand = (await db.brand.create({ data: { organizationId: ids.org, name: "Drafts brand", slug: `pdt-b-${suffix}` } })).id;
  ids.owner = (await db.user.create({ data: { email: `pdt-o-${suffix}@example.com`, name: "Owner" } })).id;
  ids.teammate = (await db.user.create({ data: { email: `pdt-t-${suffix}@example.com`, name: "Teammate" } })).id;
  ids.agentUser = (await db.user.create({ data: { email: `pdt-a-${suffix}@example.com`, name: "Agent" } })).id;
  await db.$queryRaw`SELECT public.promo_project_stages_seed(${ids.org}::uuid)`;
  const writing = await db.promoProjectStage.findFirstOrThrow({ where: { organizationId: ids.org, brandId: null, name: "Writing" } });
  const scope = { organizationId: ids.org, brandId: ids.brand, actorId: ids.owner, userId: ids.owner };
  const made = await createProject(scope, { title: "Agent drafts", publicationId: null, guruIds: [], format: null, targetedDate: null, launchDate: null, launchEstimated: false, notes: null, hotlistPageUrl: null, promoFileUrl: null, stageId: writing.id, copywriterIds: [] });
  if (!made.ok) throw new Error(made.error);
  ids.project = made.id;
  ids.promo = made.promoId;
  const draft = await addDraft(scope, (await loadProject(ids.org, made.id))!, { text: `Agent draft copy ${suffix}. ` + "Dear reader, the next big thing is here. ".repeat(20), source: "pasted", note: null, file: null }, "Owner");
  if (!draft.ok) throw new Error(draft.error);
  ids.draft = draft.id;
});

afterAll(async () => {
  if (ids.org) await db.organization.deleteMany({ where: { id: ids.org } });
  await db.user.deleteMany({ where: { id: { in: [ids.owner, ids.teammate, ids.agentUser] } } });
  await db.plan.deleteMany({ where: { id: ids.plan } });
});

describe("promo draft tools", () => {
  it("the owner's agent lists and reads the drafts", async () => {
    const list = await tool("promo_drafts_list").run(ctx(ids.owner, RW), { project: ids.project });
    expect((list.data as { drafts: { label: string }[] }).drafts.map((d) => d.label)).toEqual(["Draft 1"]);
    const got = await tool("promo_draft_get").run(ctx(ids.owner, RW), { project: ids.project, draft: ids.draft });
    expect((got.data as { text: string }).text).toContain(`Agent draft copy ${suffix}`);
  });

  it("a teammate's agent sees only the count, even with View promo drafts in its subject", async () => {
    const list = await tool("promo_drafts_list").run(ctx(ids.teammate, [...RW, "editorial.drafts.view_all"]), { project: ids.project });
    expect(list.data).toMatchObject({ drafts: 1, copy: expect.stringMatching(/Copy opens to the team at CUB/) });
    expect(JSON.stringify(list.data)).not.toContain(`Agent draft copy ${suffix}`);
    await expect(tool("promo_draft_get").run(ctx(ids.teammate, RW), { project: ids.project, draft: ids.draft })).rejects.toThrow(/Copy opens/);
    await expect(tool("promo_draft_analyze").run(ctx(ids.teammate, RW), { project: ids.project })).rejects.toThrow(/Copy opens/);
    await expect(tool("promo_go_live").run(ctx(ids.teammate, RW), { project: ids.project })).rejects.toThrow(/Copy opens/);
  });

  it("analyze and Go Live need editorial.write", async () => {
    await expect(tool("promo_draft_analyze").run(ctx(ids.owner, ["editorial.read"]), { project: ids.project })).rejects.toThrow(/editorial.write/);
    await expect(tool("promo_go_live").run(ctx(ids.owner, ["editorial.read"]), { project: ids.project })).rejects.toThrow(/editorial.write/);
    expect(tool("promo_go_live")).toMatchObject({ effect: "write", permission: "editorial.write" });
  });

  it("the owner's agent queues an analysis", async () => {
    const r = await tool("promo_draft_analyze").run(ctx(ids.owner, RW), { project: ids.project });
    expect(r.data).toMatchObject({ message: expect.stringMatching(/Analyzing Draft 1/) });
    expect((await db.promoDraft.findUniqueOrThrow({ where: { id: ids.draft } })).analysisStatus).toBe("queued");
    pending.length = 0;
    await db.promoDraft.update({ where: { id: ids.draft }, data: { analysisStatus: "none" } });
  });

  it("calendar_update never launches a draft promo; promo_go_live does", async () => {
    await expect(tool("calendar_update").run(ctx(ids.owner, RW), { kind: "promo", id: ids.project, fields: { stage: "Complete" } })).rejects.toThrow(/promo_go_live/);
    const r = await tool("promo_go_live").run(ctx(ids.owner, RW), { project: ids.project });
    expect(r.data).toMatchObject({ message: expect.stringMatching(/Draft 1 is live/) });
    // draft-promos: the test reads its own promo.
    expect((await db.promo.findUniqueOrThrow({ where: { id: ids.promo } })).lifecycle).toBe("live");
  });
});
