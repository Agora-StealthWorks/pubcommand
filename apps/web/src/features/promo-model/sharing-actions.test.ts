import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The two sharing save actions check who may save: the platform switch only for platform admins (super admin, admin),
 * the organization opt-out only for people with settings.manage. Nothing is saved otherwise.
 */
const redirect = vi.fn((to: string) => {
  throw new Error(`REDIRECT ${to}`);
});
vi.mock("next/navigation", () => ({ redirect: (to: string) => redirect(to) }));

const auth = { readSession: vi.fn(), readStaff: vi.fn(), staffReady: vi.fn(() => true) };
vi.mock("@/lib/auth", () => auth);

const orgMutation = vi.fn();
vi.mock("@/server/org-mutation", () => ({ orgMutation: (permission: string) => orgMutation(permission) }));

const sharing = { setPlatformSharing: vi.fn(async () => undefined), setOrgSharing: vi.fn(async () => undefined) };
vi.mock("./sharing", () => sharing);

const { savePlatformPromoSharing, saveOrgPromoSharing } = await import("./sharing-actions");

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};

beforeEach(() => {
  vi.clearAllMocks();
  auth.readSession.mockResolvedValue({ user: { id: "u1" }, session: { id: "s1" } });
});

describe("savePlatformPromoSharing", () => {
  it("refuses staff who are not platform admins and saves nothing", async () => {
    for (const role of ["SUPPORT", "ANALYST", undefined]) {
      auth.readStaff.mockResolvedValue(role ? { role } : null);
      await expect(savePlatformPromoSharing(form({ enabled: "on" }))).rejects.toThrow(/REDIRECT \/promo-model\/sharing\?error=/);
    }
    expect(sharing.setPlatformSharing).not.toHaveBeenCalled();
  });

  it("lets a platform admin turn it off, as that admin", async () => {
    auth.readStaff.mockResolvedValue({ role: "ADMIN" });
    await expect(savePlatformPromoSharing(form({}))).rejects.toThrow(/REDIRECT \/promo-model\/sharing\?notice=/);
    expect(sharing.setPlatformSharing).toHaveBeenCalledWith(false, "u1");
  });
});

describe("saveOrgPromoSharing", () => {
  it("needs settings.manage and saves nothing when refused", async () => {
    orgMutation.mockImplementation(() => {
      throw new Error("REDIRECT /settings?error=You do not have permission.");
    });
    await expect(saveOrgPromoSharing(form({ shareSentPromos: "on" }))).rejects.toThrow(/permission/);
    expect(orgMutation).toHaveBeenCalledWith("settings.manage");
    expect(sharing.setOrgSharing).not.toHaveBeenCalled();
  });

  it("saves the organization's choices for an org admin", async () => {
    orgMutation.mockResolvedValue({ resolved: { id: "org-1" }, auth: { user: { id: "u2" } } });
    await expect(saveOrgPromoSharing(form({ shareSentPromos: "on" }))).rejects.toThrow(/REDIRECT \/settings\?notice=/);
    expect(sharing.setOrgSharing).toHaveBeenCalledWith("org-1", { shareSentPromos: true, shareSentPromoCopy: false }, "u2");
  });
});
