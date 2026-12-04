import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { rawPrisma } from "@pubcommand/db";

/**
 * The draft file download route: the owner gets the file (its type from the extension), a teammate gets 404 until
 * the copy opens. Own organization, brand and users (no seed data).
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

vi.mock("next/server", () => ({ after: () => undefined }));
vi.mock("../main-brain/learn", () => ({ learnUp: async () => undefined }));

const sfx = randomBytes(4).toString("hex");
const ids = { plan: "", org: "", brand: "", owner: "", teammate: "", project: "", draft: "" };
let viewer = "";
vi.mock("../calendar/context", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  calendarPage: async () => ({
    resolved: { id: ids.org },
    brand: { id: ids.brand },
    effectiveUserId: viewer,
    scope: { organizationId: ids.org, brandId: ids.brand },
    subject: {
      userId: viewer, organizationId: ids.org, roleId: "r", membershipBrandId: null, membershipWorkspaceId: null, exclusions: [],
      entitledModuleIds: ["editorial"], permissionModules: { "editorial.read": "editorial" },
      grants: [{ permission: "editorial.read", brandId: null, workspaceId: null, effect: "allow", roleId: "r" }],
    },
  }),
}));

const route = await import("../../app/sites/org/[slug]/editorial/promos/[projectId]/drafts/[draftId]/file/route");
const { createProject } = await import("./records");
const { addDraft } = await import("./drafts");
const { loadProject } = await import("./data");
const db = rawPrisma();

const get = () => route.GET(new Request("http://x/file"), { params: Promise.resolve({ slug: `pdf-${sfx}`, projectId: ids.project, draftId: ids.draft }) });

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
  ids.plan = (await db.plan.create({ data: { key: `pdf-${sfx}`, name: "Draft file test", seatLimit: 5, monthlyPriceCents: 0 } })).id;
  ids.org = (await db.organization.create({ data: { name: `PDF ${sfx}`, slug: `pdf-${sfx}`, planId: ids.plan, seatLimit: 5 } })).id;
  ids.brand = (await db.brand.create({ data: { organizationId: ids.org, name: "File brand", slug: `pdf-b-${sfx}` } })).id;
  ids.owner = (await db.user.create({ data: { email: `pdf-o-${sfx}@example.com`, name: "Owner" } })).id;
  ids.teammate = (await db.user.create({ data: { email: `pdf-t-${sfx}@example.com`, name: "Teammate" } })).id;
  await db.$queryRaw`SELECT public.promo_project_stages_seed(${ids.org}::uuid)`;
  const writing = await db.promoProjectStage.findFirstOrThrow({ where: { organizationId: ids.org, brandId: null, name: "Writing" } });
  const scope = { organizationId: ids.org, brandId: ids.brand, actorId: ids.owner, userId: ids.owner };
  const made = await createProject(scope, { title: "File draft", publicationId: null, guruIds: [], format: null, targetedDate: null, launchDate: null, launchEstimated: false, notes: null, hotlistPageUrl: null, promoFileUrl: null, stageId: writing.id, copywriterIds: [] });
  if (!made.ok) throw new Error(made.error);
  ids.project = made.id;
  const draft = await addDraft(scope, (await loadProject(ids.org, made.id))!, { text: "Dear reader, the next big thing is here. ".repeat(20), source: "pdf_text", note: null, file: { filename: "v1.pdf", mimeType: "text/html", data: new Uint8Array([37, 80, 68, 70]) } }, "Owner");
  if (!draft.ok) throw new Error(draft.error);
  ids.draft = draft.id;
});

afterAll(async () => {
  if (ids.org) await db.organization.deleteMany({ where: { id: ids.org } });
  await db.user.deleteMany({ where: { id: { in: [ids.owner, ids.teammate] } } });
  await db.plan.deleteMany({ where: { id: ids.plan } });
});

describe("draft file download", () => {
  it("a teammate gets 404 before the copy opens", async () => {
    viewer = ids.teammate;
    expect((await get()).status).toBe(404);
  });

  it("the owner gets the file, typed by its extension (not the type the browser sent)", async () => {
    viewer = ids.owner;
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(res.headers.get("content-disposition")).toContain("v1.pdf");
    expect([...new Uint8Array(await res.arrayBuffer())]).toEqual([37, 80, 68, 70]);
  });

  it("everyone once the copy has opened", async () => {
    await db.promoProject.update({ where: { id: ids.project }, data: { copyOpenedAt: new Date() } });
    viewer = ids.teammate;
    expect((await get()).status).toBe(200);
  });
});
