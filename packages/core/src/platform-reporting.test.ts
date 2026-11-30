import { describe, expect, it } from "vitest";
import { PLATFORM_PERMISSIONS, platformCan } from "./platform";

describe("Reporting permissions", () => {
  it("lets super admins and ops read Reporting, and only super admins change its sources", () => {
    expect(platformCan("SUPER_ADMIN", PLATFORM_PERMISSIONS.viewReporting)).toBe(true);
    expect(platformCan("OPS", PLATFORM_PERMISSIONS.viewReporting)).toBe(true);
    expect(platformCan("SUPPORT", PLATFORM_PERMISSIONS.viewReporting)).toBe(false);
    expect(platformCan("BILLING", PLATFORM_PERMISSIONS.viewReporting)).toBe(false);
    expect(platformCan("SUPER_ADMIN", PLATFORM_PERMISSIONS.manageReporting)).toBe(true);
    expect(platformCan("OPS", PLATFORM_PERMISSIONS.manageReporting)).toBe(false);
  });
});
