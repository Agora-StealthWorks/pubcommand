import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/org", () => ({ getOrgContext: vi.fn() }));
vi.mock("@/lib/request", () => ({ currentRequest: vi.fn() }));

const { canEditTemplate } = await import("./context");

describe("who can edit a chart template", () => {
  it("lets anyone on the team edit the team's templates", () => {
    expect(canEditTemplate({ locked: false }, { canManage: false })).toBe(true);
    expect(canEditTemplate({ locked: false }, { canManage: true })).toBe(true);
  });

  it("keeps starter templates for ChartBuilder admins (charts.write)", () => {
    expect(canEditTemplate({ locked: true }, { canManage: false })).toBe(false);
    expect(canEditTemplate({ locked: true }, { canManage: true })).toBe(true);
  });
});
