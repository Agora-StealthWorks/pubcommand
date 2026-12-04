import type { AccessGrant, AccessSubject } from "@pubcommand/core";
import { describe, expect, it } from "vitest";
import { readableCalendarBrands } from "./brand-scope";

const ORG = "00000000-0000-4000-8000-000000000001";
const A = { id: "aaaaaaaa-0000-4000-8000-000000000001", name: "Alpha" };
const B = { id: "bbbbbbbb-0000-4000-8000-000000000002", name: "Beta" };
const C = { id: "cccccccc-0000-4000-8000-000000000003", name: "Gamma" };

function subject(grants: Partial<AccessGrant>[], extra: Partial<AccessSubject> = {}): AccessSubject {
  return {
    userId: "user",
    organizationId: ORG,
    roleId: "role",
    membershipBrandId: null,
    membershipWorkspaceId: null,
    grants: grants.map((g) => ({ permission: "editorial.read", effect: "allow", brandId: null, workspaceId: null, roleId: "role", ...g })),
    exclusions: [],
    entitledModuleIds: ["editorial"],
    permissionModules: { "editorial.read": "editorial" },
    ...extra,
  };
}

describe("All brands in this organization: only brands the person may read", () => {
  it("a role limited to brand A never gets brand B, and is not offered the switch", () => {
    const out = readableCalendarBrands(subject([{ brandId: A.id }]), ORG, A, [A, B, C]);
    expect(out.brands.map((b) => b.id)).toEqual([A.id]);
    expect(out.canAll).toBe(false);
  });

  it("a brand membership limits it to that brand", () => {
    const out = readableCalendarBrands(subject([{}], { membershipBrandId: A.id }), ORG, A, [A, B, C]);
    expect(out.brands.map((b) => b.id)).toEqual([A.id]);
  });

  it("an exclusion or a deny grant on one brand leaves it out", () => {
    const excluded = subject([{}], { exclusions: [{ permission: "editorial.read", userId: null, roleId: "role", brandId: B.id, workspaceId: null }] });
    expect(readableCalendarBrands(excluded, ORG, A, [A, B, C]).brands.map((b) => b.id)).toEqual([A.id, C.id]);
    const denied = subject([{}, { brandId: C.id, effect: "deny" }]);
    expect(readableCalendarBrands(denied, ORG, A, [A, B, C]).brands.map((b) => b.id)).toEqual([A.id, B.id]);
  });

  it("an organization-wide reader gets every brand, current brand first", () => {
    const out = readableCalendarBrands(subject([{}]), ORG, B, [A, B, C]);
    expect(out.brands.map((b) => b.id)).toEqual([B.id, A.id, C.id]);
    expect(out.canAll).toBe(true);
  });
});
