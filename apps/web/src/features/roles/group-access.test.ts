import { describe, expect, it } from "vitest";
import { allModuleIds, groupAppSections, readGroupAppForm } from "./group-access";

describe("group app access form", () => {
  it("offers only entitled apps with read or write permissions", () => {
    const sections = groupAppSections(["forms", "settings"]);
    expect(sections.map((section) => section.id)).toEqual(["forms"]);
    expect(sections[0]!.levels).not.toContain("NONE");
    expect(groupAppSections(allModuleIds()).some((section) => section.id === "settings")).toBe(false);
  });

  it("ignores apps the organization does not have, even if the form sends them", () => {
    const form = new FormData();
    form.set("app:forms", "EDIT");
    form.set("app:websites", "MANAGE");
    expect(readGroupAppForm(form, groupAppSections(["forms"]))).toEqual({ desired: { forms: "EDIT" } });
  });

  it("refuses a level the app does not have", () => {
    const form = new FormData();
    form.set("app:forms", "OWNER");
    expect(readGroupAppForm(form, groupAppSections(["forms"]))).toHaveProperty("error");
  });
});
