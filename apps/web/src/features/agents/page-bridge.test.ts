import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { makeAgentPass, readAgentPass } from "./assertion";
import { checkPath, describeForm, destructiveSubmit, readPage, viewPathAllowed, type PageForm } from "./page-bridge";
import { ToolError } from "./tool-kit";

const previous = process.env.AUTH_SECRET;
beforeAll(() => {
  process.env.AUTH_SECRET = "test-secret-for-agent-passes";
});
afterAll(() => {
  process.env.AUTH_SECRET = previous;
});

const pass = { u: "user", o: "org", h: "org", a: "agent", t: "token", b: null, l: "org_viewer" };

describe("agent passes", () => {
  it("round-trip, and refuse tampering and expiry", () => {
    const value = makeAgentPass(pass, 1_000_000);
    expect(readAgentPass(value, 1_000_500)).toMatchObject(pass);
    expect(readAgentPass(value, 1_000_000 + 121_000)).toBeNull();
    const [body, signature] = value.split(".");
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body!, "base64url").toString()), l: "org_admin" })).toString("base64url");
    expect(readAgentPass(`${forged}.${signature}`, 1_000_500)).toBeNull();
    expect(readAgentPass("garbage", 1_000_500)).toBeNull();
    expect(readAgentPass(null)).toBeNull();
  });
});

describe("page bridge", () => {
  it("keeps agents off their own management, accounts, billing and domains", () => {
    expect(checkPath("/funnels?tab=setup")).toBe("/funnels?tab=setup");
    for (const path of ["/agents", "/agents/approvals", "/account", "/billing", "/settings/domains", "/api/mcp", "/sites/org/x", "//evil.example.com", "funnels"]) {
      expect(() => checkPath(path)).toThrow(ToolError);
    }
  });

  it("keeps every agent (even one that copied an Owner role) off people, roles and groups", () => {
    for (const path of ["/settings/users", "/settings/users/abc", "/settings/roles", "/settings/roles/new", "/settings/groups"]) {
      expect(() => checkPath(path), path).toThrow(ToolError);
    }
    expect(checkPath("/settings")).toBe("/settings");
    expect(viewPathAllowed("/settings/users")).toBe(false);
  });

  it("read-only browsing never downloads opt-ins, exports, reports or bundles", () => {
    for (const path of ["/funnels/f1/optins", "/funnels/f1/sms-optins", "/mini-blog/s1/optins", "/websites/signups/export", "/forms/f1/report", "/forms/f1/export", "/support/agents/a1/bundle", "/intel/export"]) {
      expect(viewPathAllowed(path), path).toBe(false);
    }
    for (const path of ["/funnels/f1", "/reporting", "/forms/f1", "/brain"]) expect(viewPathAllowed(path), path).toBe(true);
  });

  it("reads a page's text, links and action forms without exposing internal action fields", () => {
    const html = `<html><head><title>Funnels · Acme</title></head><body>
      <aside><nav><a href="/settings">Settings</a></nav></aside>
      <main><h1>Launch funnels</h1><p>Video-series launches.</p><a href="/funnels/123">MAHA launch</a>
        <form action="" method="POST" enctype="multipart/form-data">
          <input type="hidden" name="$ACTION_ID_abc123" value="" />
          <input type="hidden" name="siteId" value="s1" />
          <h2>New funnel</h2>
          <label for="n">Name</label><input id="n" name="name" required value="" />
          <select name="mode"><option value="evergreen" selected>Evergreen</option><option value="live">Live</option></select>
          <label><input type="checkbox" name="waitlist" checked /> Waitlist</label>
          <button type="submit" name="intent" value="create">Create</button>
        </form>
        <form action="/search" method="get"><input name="q" /></form>
      </main></body></html>`;
    const page = readPage("/funnels?notice=Saved.", 200, html);
    expect(page.title).toBe("Funnels · Acme");
    expect(page.message).toEqual({ notice: "Saved." });
    expect(page.text).toContain("# Launch funnels");
    expect(page.links).toEqual([{ text: "MAHA launch", href: "/funnels/123" }]);
    expect(page.forms).toHaveLength(1);
    const form = describeForm(page.forms[0]!);
    expect(form.title).toBe("New funnel");
    expect(form.fields.map((f) => f.name)).toEqual(["name", "mode", "waitlist"]);
    expect(form.fields[0]).toMatchObject({ label: "Name", required: true });
    expect(form.fields[1]!.options?.[0]).toMatchObject({ value: "evergreen", selected: true });
    expect(form.buttons).toEqual([{ label: "Create", name: "intent", value: "create" }]);
    expect(form.hidden).toEqual({ siteId: "s1" });
    expect(JSON.stringify(form)).not.toContain("$ACTION");
  });
});

describe("destructive forms (below Admin, the bridge refuses them)", () => {
  const form = (title: string, buttons: PageForm["buttons"], hidden: PageForm["hidden"] = []): PageForm => ({ index: 0, title, fields: [], buttons, hidden, actionFields: [["$ACTION_ID_1", ""]] });
  const save = { label: "Save", name: "intent", value: "save" };

  it("spots delete, remove, archive, merge, purge and trash in a button, the form or an intent", () => {
    expect(destructiveSubmit(form("Edit funnel", [save]), save, {})).toBe(false);
    // Words in ordinary content never count.
    expect(destructiveSubmit(form("Edit funnel", [save]), save, { body: "Remove the old intro and merge the two paragraphs." })).toBe(false);
    for (const label of ["Delete", "Remove page", "Archive", "Merge into…", "Purge", "Move to trash"]) {
      const button = { label, name: null, value: null };
      expect(destructiveSubmit(form("Funnel", [button]), button, {}), label).toBe(true);
    }
    const confirm = { label: "Confirm", name: null, value: null };
    expect(destructiveSubmit(form("Delete this form", [confirm]), confirm, {})).toBe(true);
    const go = { label: "Go", name: "intent", value: "delete" };
    expect(destructiveSubmit(form("Post", [go]), go, {})).toBe(true);
    expect(destructiveSubmit(form("Post", [save]), save, { intent: "trash" })).toBe(true);
    expect(destructiveSubmit(form("Post", [save], [["action", "delete_post"]]), save, {})).toBe(true);
  });

  it("spots discard, clear, reset, unlink, retire and revoke too", () => {
    for (const label of ["Discard this upload", "Clear", "Reset", "Unlink", "Retire", "Revoke key"]) {
      const button = { label, name: null, value: null };
      expect(destructiveSubmit(form("Import", [button]), button, {}), label).toBe(true);
    }
  });

  it("reads an icon-only button's aria-label or title, and refuses it when it deletes", () => {
    const html = `<main>
      <form><input type="hidden" name="$ACTION_ID_x" value="" /><h2>Discard this upload</h2><button type="submit">Discard this upload</button></form>
      <form><input type="hidden" name="$ACTION_ID_y" value="" /><input type="hidden" name="id" value="f1" /><button type="submit" aria-label="Delete">×</button></form>
      <form><input type="hidden" name="$ACTION_ID_z" value="" /><button type="submit" title="Remove file">🗑</button></form>
    </main>`;
    const page = readPage("/promos/p1", 200, html);
    expect(page.forms).toHaveLength(3);
    const [discard, cross, bin] = page.forms;
    expect(destructiveSubmit(discard!, discard!.buttons[0]!, {})).toBe(true);
    expect(cross!.buttons[0]).toMatchObject({ label: "Delete", hint: "Delete" });
    expect(destructiveSubmit(cross!, cross!.buttons[0]!, {})).toBe(true);
    // Even when a hint is not the label, it still counts.
    expect(destructiveSubmit(cross!, { label: "×", name: null, value: null, hint: "Delete" }, {})).toBe(true);
    expect(destructiveSubmit(bin!, bin!.buttons[0]!, {})).toBe(true);
  });
});
