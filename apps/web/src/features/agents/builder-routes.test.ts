import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { rawPrisma, tenantDb } from "@pubcommand/db";
import { createField } from "../../../../../modules/forms/fields";

/**
 * The agent endpoints for the browser-only editors (/agent-api/forms/<id>, /agent-api/research/<id>):
 * 404 without an agent pass, nothing from another organization, and the saves run the apps' own
 * actions (saveForm, outlineAction, addSource) with their audit entries. Against the local database;
 * the AI is never called (the extraction after a new source is only queued).
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const pending: (() => unknown)[] = [];
vi.mock("next/server", async (importOriginal) => ({ ...(await importOriginal<Record<string, unknown>>()), after: (fn: () => unknown) => void pending.push(fn) }));

type Org = { id: string; slug: string; brandId: string };
const state: { pass: boolean; actingAs: Org | null; perms: Set<string>; mayDelete: boolean } = { pass: true, actingAs: null, perms: new Set(), mayDelete: true };
const ALL = ["forms.read", "forms.write", "forms.export", "research.read", "research.write"];

vi.mock("@/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  readAgentPassFromRequest: async () => (state.pass ? { u: ids.user, o: state.actingAs?.id, b: state.actingAs?.brandId, l: "org_editor" } : null),
  // As the real check does for a page-bridge call: back with ?error= when the agent's level does not allow deletes.
  assertAgentMay: async (effect: string) => {
    if (effect === "delete" && !state.mayDelete) (await import("next/navigation")).redirect("/research?error=This%20agent%20may%20not%20remove%20things.");
  },
}));
vi.mock("@/lib/request", () => ({ currentRequest: async () => ({ site: { kind: "org", slug: state.actingAs!.slug }, origin: "http://localhost", host: "localhost", pathname: "/" }) }));
vi.mock("@/lib/org", () => ({
  getOrgContext: async () => {
    const org = state.actingAs!;
    const brand = { id: org.brandId, organizationId: org.id, name: "Brand", slug: "b", niche: "finance", audience: null, complianceNotes: null };
    return {
      kind: "ok",
      request: { host: `${org.slug}.localhost`, site: { kind: "org", slug: org.slug } },
      resolved: { id: org.id, slug: org.slug },
      auth: { user: { id: ids.user, email: ids.email } },
      subject: { entitledModuleIds: ["forms", "research", "copy-tools", "editorial"] },
      scope: { organizationId: org.id, brandId: org.brandId },
      brand,
      brands: [brand],
      effectiveUserId: ids.user,
    };
  },
}));
vi.mock("@pubcommand/core", async (importOriginal) => ({ ...(await importOriginal<Record<string, unknown>>()), can: (_subject: unknown, permission: string) => state.perms.has(permission) }));

const formRoute = await import("../../app/sites/org/[slug]/agent-api/forms/[formId]/route");
const researchRoute = await import("../../app/sites/org/[slug]/agent-api/research/[projectId]/route");

const tag = randomUUID().slice(0, 8);
const ids = { plan: "", user: "", email: `agent-${tag}@agents.pubcommand.invalid`, form: "", project: "", card: "", idea: "", otherIdea: "" };
const extraUsers: string[] = [];
const orgs: { a: Org; b: Org } = { a: { id: "", slug: `agent-api-a-${tag}`, brandId: "" }, b: { id: "", slug: `agent-api-b-${tag}`, brandId: "" } };

const params = <T extends Record<string, string>>(org: Org, rest: T) => ({ params: Promise.resolve({ slug: org.slug, ...rest }) });
const call = (method: string, path: string, body?: unknown) =>
  new Request(`http://localhost${path}`, { method, ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }) });
const as = (org: Org, perms = ALL) => {
  state.pass = true;
  state.actingAs = org;
  state.perms = new Set(perms);
  state.mayDelete = true;
};

beforeAll(async () => {
  const plan = await rawPrisma().plan.create({ data: { key: `agent-api-${tag}`, name: "Agent API test", seatLimit: 5 } });
  ids.plan = plan.id;
  const user = await rawPrisma().user.create({ data: { email: ids.email, name: "Test agent" } });
  ids.user = user.id;
  for (const org of [orgs.a, orgs.b]) {
    const row = await rawPrisma().organization.create({ data: { name: org.slug, slug: org.slug, planId: plan.id, seatLimit: 5 } });
    org.id = row.id;
    org.brandId = (await tenantDb(org.id).brand.create({ data: { organizationId: org.id, name: "Brand", slug: `b-${tag}` } })).id;
  }
  const db = tenantDb(orgs.a.id);
  const theme = await db.formTheme.create({ data: { organizationId: orgs.a.id, brandId: orgs.a.brandId, name: "Theme", privacyPolicyUrl: "https://example.com/privacy" } });
  const form = await db.form.create({ data: { organizationId: orgs.a.id, brandId: orgs.a.brandId, themeId: theme.id, title: "Signup", slug: `signup-${tag}` } });
  ids.form = form.id;
  const email = { ...createField("email", randomUUID()), label: "Email" };
  await db.formField.create({ data: { id: email.id, organizationId: orgs.a.id, formId: form.id, position: 0, type: "email", label: "Email", config: {}, visibility: {}, skipLogic: {} } });
  await db.formResponse.create({ data: { organizationId: orgs.a.id, formId: form.id, status: "COMPLETE", resumeToken: `t-${tag}`, answers: { [email.id]: "reader@example.com" }, completedAt: new Date() } });
  const project = await db.researchProject.create({ data: { organizationId: orgs.a.id, brandId: orgs.a.brandId, ownerId: user.id, name: "Gold" } });
  ids.project = project.id;
  ids.card = (await db.researchCard.create({ data: { organizationId: orgs.a.id, projectId: project.id, topic: "Central banks", summary: "They buy gold." } })).id;
  ids.idea = (await db.copyIdea.create({ data: { organizationId: orgs.a.id, brandId: orgs.a.brandId, ownerId: user.id, title: "Gold idea" } })).id;
  const someone = await rawPrisma().user.create({ data: { email: `someone-${tag}@example.com`, name: "Someone" } });
  extraUsers.push(someone.id);
  ids.otherIdea = (await db.copyIdea.create({ data: { organizationId: orgs.a.id, brandId: orgs.a.brandId, ownerId: someone.id, title: "Not yours" } })).id;
});

afterAll(async () => {
  for (const org of [orgs.a, orgs.b]) if (org.id) await rawPrisma().organization.deleteMany({ where: { id: org.id } });
  if (ids.user) await rawPrisma().user.deleteMany({ where: { id: { in: [ids.user, ...extraUsers] } } });
  if (ids.plan) await rawPrisma().plan.deleteMany({ where: { id: ids.plan } });
});

describe("/agent-api/forms/<id>", () => {
  it("is 404 without an agent pass", async () => {
    as(orgs.a);
    state.pass = false;
    expect((await formRoute.GET(call("GET", "/x"), params(orgs.a, { formId: ids.form }))).status).toBe(404);
    expect((await formRoute.PUT(call("PUT", "/x", { settings: { title: "Hacked" } }), params(orgs.a, { formId: ids.form }))).status).toBe(404);
  });

  it("returns the builder's fields, settings, choices and field types", async () => {
    as(orgs.a);
    const data = await (await formRoute.GET(call("GET", "/x"), params(orgs.a, { formId: ids.form }))).json();
    expect(data.form).toMatchObject({ id: ids.form, status: "draft", can_edit: true, publish_problems: [] });
    expect(data.fields.map((f: { type: string }) => f.type)).toEqual(["email"]);
    expect(data.settings).toMatchObject({ title: "Signup", slug: `signup-${tag}` });
    expect(data.field_types.some((t: { type: string }) => t.type === "single_choice")).toBe(true);
    expect(data.choices.themes).toHaveLength(1);
  });

  it("saves through saveForm: merged settings, new fields with rules, unknown keys reported", async () => {
    as(orgs.a);
    const before = await (await formRoute.GET(call("GET", "/x"), params(orgs.a, { formId: ids.form }))).json();
    const res = await formRoute.PUT(
      call("PUT", "/x", {
        fields: [
          { id: before.fields[0].id },
          { id: "q_plan", type: "single_choice", label: "Plan", config: { choices: ["Basic", "Pro"], maxLength: 3 } },
          { type: "short_text", label: "Company", visibility: { action: "show", match: "all", rules: [{ fieldId: "q_plan", op: "answered" }] }, colour: "red" },
        ],
        settings: { title: "Signup 2", nonsense: 1 },
      }),
      params(orgs.a, { formId: ids.form }),
    );
    const saved = await res.json();
    expect(res.status).toBe(200);
    expect(saved.ignored).toEqual(expect.arrayContaining(["fields[1].config.maxLength (not used by single_choice)", "fields[2].colour", "settings.nonsense"]));
    const after = await (await formRoute.GET(call("GET", "/x"), params(orgs.a, { formId: ids.form }))).json();
    expect(after.settings).toMatchObject({ title: "Signup 2", slug: `signup-${tag}` });
    expect(after.fields.map((f: { label: string }) => f.label)).toEqual(["Email", "Plan", "Company"]);
    expect(after.fields[2].visibility.rules[0].fieldId).toBe(after.fields[1].id);
    expect(after.fields[1].config.choices.map((c: { label: string }) => c.label)).toEqual(["Basic", "Pro"]);
    const audit = await tenantDb(orgs.a.id).auditLog.findFirst({ where: { action: "forms.form.saved", targetId: ids.form } });
    expect(audit).toMatchObject({ actorId: ids.user, targetType: "form" });
  });

  it("refuses a save without forms.write", async () => {
    as(orgs.a, ["forms.read"]);
    expect((await formRoute.PUT(call("PUT", "/x", { settings: { title: "No" } }), params(orgs.a, { formId: ids.form }))).status).toBe(403);
  });

  it("reads responses only with forms.export", async () => {
    as(orgs.a, ["forms.read", "forms.write"]);
    expect((await formRoute.GET(call("GET", "/x?responses=complete"), params(orgs.a, { formId: ids.form }))).status).toBe(403);
    as(orgs.a);
    const data = await (await formRoute.GET(call("GET", "/x?responses=complete"), params(orgs.a, { formId: ids.form }))).json();
    expect(data.total).toBe(1);
    expect(data.responses[0].answers).toEqual({ Email: "reader@example.com" });
  });

  it("never reaches another organization's form", async () => {
    as(orgs.b);
    expect((await formRoute.GET(call("GET", "/x"), params(orgs.b, { formId: ids.form }))).status).toBe(404);
    expect((await formRoute.PUT(call("PUT", "/x", { settings: { title: "Other org" } }), params(orgs.b, { formId: ids.form }))).status).toBe(404);
    const form = await tenantDb(orgs.a.id).form.findFirst({ where: { id: ids.form } });
    expect(form?.title).toBe("Signup 2");
  });
});

describe("/agent-api/research/<id>", () => {
  it("is 404 without an agent pass", async () => {
    as(orgs.a);
    state.pass = false;
    expect((await researchRoute.GET(call("GET", "/x"), params(orgs.a, { projectId: ids.project }))).status).toBe(404);
    expect((await researchRoute.PUT(call("PUT", "/x", { ops: [{ op: "addSection" }] }), params(orgs.a, { projectId: ids.project }))).status).toBe(404);
  });

  it("edits the outline through outlineAction, with names for new sections and bullets", async () => {
    as(orgs.a);
    const res = await researchRoute.PUT(
      call("PUT", "/x", {
        ops: [
          { op: "addSection", title: "Why gold", as: "why" },
          { op: "addBullet", sectionId: "why", text: "Central banks are buying", as: "b1" },
          { op: "placeCard", cardId: ids.card, bulletId: "b1" },
        ],
      }),
      params(orgs.a, { projectId: ids.project }),
    );
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.outline).toEqual([{ id: data.done[0].created, title: "Why gold", bullets: [{ id: data.done[1].created, text: "Central banks are buying", cardIds: [ids.card] }] }]);
    const audits = await tenantDb(orgs.a.id).auditLog.findMany({ where: { targetId: ids.project, action: { startsWith: "research.outline." } } });
    expect(audits.map((a) => a.action).sort()).toEqual(["research.outline.addBullet", "research.outline.addSection", "research.outline.placeCard"]);

    const bad = await researchRoute.PUT(call("PUT", "/x", { ops: [{ op: "renameSection", sectionId: randomUUID(), title: "x" }] }), params(orgs.a, { projectId: ids.project }));
    expect(bad.status).toBe(400);
    expect((await bad.json()).error).toMatch(/Change 1 \(renameSection\)/);
  });

  it("adds a source through addSource and queues the extraction", async () => {
    as(orgs.a);
    const text = "Central banks bought more than one thousand tonnes of gold in each of the last three years, a record pace. ".repeat(3);
    const res = await researchRoute.POST(call("POST", "/x", { kind: "text", text, title: "Gold report" }), params(orgs.a, { projectId: ids.project }));
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.source).toMatchObject({ title: "Gold report", status: "QUEUED" });
    expect(pending.length).toBeGreaterThan(0);
    const project = await (await researchRoute.GET(call("GET", "/x"), params(orgs.a, { projectId: ids.project }))).json();
    expect(project.sources.map((s: { title: string }) => s.title)).toContain("Gold report");
    expect(project.cards.map((c: { id: string }) => c.id)).toContain(ids.card);
    expect(project.markdown).toContain("Why gold");
  });

  it("links and unlinks through PATCH (saveResearchLinks), and a read-only agent cannot unlink", async () => {
    const IDEAS = [...ALL, "copy-tools.read"];
    as(orgs.a, IDEAS);
    state.pass = false;
    expect((await researchRoute.PATCH(call("PATCH", "/x", { idea: ids.idea }), params(orgs.a, { projectId: ids.project }))).status).toBe(404);
    as(orgs.a, IDEAS);
    expect((await researchRoute.PATCH(call("PATCH", "/x", {}), params(orgs.a, { projectId: ids.project }))).status).toBe(400);
    // Someone else's idea is refused.
    const refused = await researchRoute.PATCH(call("PATCH", "/x", { idea: ids.otherIdea }), params(orgs.a, { projectId: ids.project }));
    expect(refused.status).toBe(400);
    expect((await refused.json()).error).toMatch(/your own Big Ideas/);
    // The agent's own idea: linked, owner-only, audited.
    const linked = await researchRoute.PATCH(call("PATCH", "/x", { idea: ids.idea }), params(orgs.a, { projectId: ids.project }));
    expect(linked.status).toBe(200);
    const project = await (await researchRoute.GET(call("GET", "/x"), params(orgs.a, { projectId: ids.project }))).json();
    expect(project.project.links).toEqual({ idea: ids.idea, promo_project: null, owner_only: true });
    expect(await tenantDb(orgs.a.id).auditLog.count({ where: { targetId: ids.project, action: "research.idea.linked" } })).toBe(1);
    // An agent whose level does not allow deletes cannot unlink: refused, the link stays.
    as(orgs.a, IDEAS);
    state.mayDelete = false;
    const blocked = await researchRoute.PATCH(call("PATCH", "/x", { idea: null }), params(orgs.a, { projectId: ids.project }));
    expect(blocked.status).toBe(400);
    expect((await blocked.json()).error).toMatch(/may not remove/);
    expect((await tenantDb(orgs.a.id).researchProject.findFirst({ where: { id: ids.project }, select: { ideaId: true } }))?.ideaId).toBe(ids.idea);
    // Allowed: unlinked, and the notice says what reopens.
    as(orgs.a, IDEAS);
    const unlinked = await researchRoute.PATCH(call("PATCH", "/x", { idea: null }), params(orgs.a, { projectId: ids.project }));
    expect(unlinked.status).toBe(200);
    expect((await unlinked.json()).message).toMatch(/admins can see it/);
    expect((await tenantDb(orgs.a.id).researchProject.findFirst({ where: { id: ids.project }, select: { ideaId: true } }))?.ideaId).toBeNull();
  });

  it("never reaches another organization's project", async () => {
    as(orgs.b);
    expect((await researchRoute.GET(call("GET", "/x"), params(orgs.b, { projectId: ids.project }))).status).toBe(404);
    expect((await researchRoute.PUT(call("PUT", "/x", { ops: [{ op: "addSection" }] }), params(orgs.b, { projectId: ids.project }))).status).toBe(404);
    expect((await researchRoute.POST(call("POST", "/x", { kind: "text", text: "x".repeat(200) }), params(orgs.b, { projectId: ids.project }))).status).toBe(404);
  });
});
