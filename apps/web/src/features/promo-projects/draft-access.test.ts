import { describe, expect, it } from "vitest";
import { AGENT_NEVER_PERMISSIONS } from "@pubcommand/core";
import { canSeeDrafts, draftAccess, lockedLine, VIEW_ALL_DRAFTS } from "./draft-access";

/** Who reads a promo project's draft copy (docs/DATA-MODEL.md): every rule. */
describe("draft visibility", () => {
  const project = (over: Partial<{ ownerId: string | null; copyOpenedAt: Date | null; people: { userId: string }[] }> = {}) => ({
    ownerId: "owner",
    copyOpenedAt: null,
    people: [{ userId: "writer" }, { userId: "shared" }],
    ...over,
  });

  it("the owner and everyone on the project (copywriters, editors, people it is shared with)", () => {
    expect(draftAccess({ userId: "owner", viewAll: false, project: project() })).toBe("owner");
    expect(draftAccess({ userId: "writer", viewAll: false, project: project() })).toBe("on_project");
    expect(draftAccess({ userId: "shared", viewAll: false, project: project() })).toBe("on_project");
  });

  it("a teammate does not, before the copy opens", () => {
    expect(canSeeDrafts({ userId: "teammate", viewAll: false, project: project() })).toBe(false);
    expect(canSeeDrafts({ userId: null, viewAll: false, project: project() })).toBe(false);
    // A project whose owner left still hides the copy from teammates.
    expect(canSeeDrafts({ userId: "teammate", viewAll: false, project: project({ ownerId: null }) })).toBe(false);
  });

  it("View promo drafts (and platform admins, whose subjects hold every permission)", () => {
    expect(draftAccess({ userId: "teammate", viewAll: true, project: project() })).toBe("view_all");
  });

  it("everyone once the project has reached a stage that opens the copy", () => {
    expect(draftAccess({ userId: "teammate", viewAll: false, project: project({ copyOpenedAt: new Date() }) })).toBe("opened");
  });

  it("agents never hold View promo drafts", () => {
    expect(AGENT_NEVER_PERMISSIONS).toContain(VIEW_ALL_DRAFTS);
  });

  it("tells a teammate when the copy opens", () => {
    expect(lockedLine("CUB")).toBe("Copy opens to the team at CUB.");
    expect(lockedLine(null)).toMatch(/owner and the people on it/);
  });
});
