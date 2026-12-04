import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Settings → Calendar actions answer with the save's own message: "Use its own list" passes back the error from
 * adoptOwnStageList, and a copy platform email save that races another (P2002) gets a plain message.
 */
vi.mock("server-only", () => ({}));

class Redirect extends Error {
  constructor(readonly to: string) {
    super(`redirect ${to}`);
  }
}
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Redirect(to);
  },
}));
vi.mock("@/lib/auth", () => ({ assertAgentMay: async () => undefined }));

const BRAND = "11111111-1111-4111-8111-111111111111";
const viewer = { organizationId: "22222222-2222-4222-8222-222222222222", actorId: "33333333-3333-4333-8333-333333333333", canStages: true, canEmail: true };
vi.mock("./settings-context", () => ({
  calendarSettingsContext: async () => viewer,
  settingsBrand: () => ({ brandId: BRAND, name: "Brand" }),
}));

const adoptOwn = vi.fn();
vi.mock("./stage-settings", () => ({ adoptOwnStageList: (...args: unknown[]) => adoptOwn(...args), adoptDefaultStageList: vi.fn(), saveStageList: vi.fn() }));

const create = vi.fn();
vi.mock("@pubcommand/db", () => ({
  appendOrgAudit: vi.fn(),
  tenantDb: () => ({ calendarEmailTemplate: { findFirst: async () => null, create: (...args: unknown[]) => create(...args), updateMany: vi.fn() } }),
}));

const { ownStagesAction, saveCopyEmailAction } = await import("./settings-actions");

async function landing(run: () => Promise<unknown>): Promise<URL> {
  try {
    await run();
  } catch (error) {
    if (error instanceof Redirect) return new URL(error.to, "https://app.test");
    throw error;
  }
  throw new Error("no redirect");
}

const form = (values: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.set(k, v);
  return f;
};

beforeEach(() => {
  adoptOwn.mockReset();
  create.mockReset();
});

describe("Settings → Calendar actions", () => {
  it("Use its own list shows the save's error", async () => {
    adoptOwn.mockResolvedValue({ ok: false, error: "Someone else changed this list at the same time. Reload the page and try again." });
    const to = await landing(() => ownStagesAction(form({ brand: BRAND })));
    expect(to.searchParams.get("error")).toBe("Someone else changed this list at the same time. Reload the page and try again.");
    expect(to.searchParams.get("notice")).toBeNull();
  });

  it("Use its own list says so when it worked", async () => {
    adoptOwn.mockResolvedValue({ ok: true, moved: 0 });
    const to = await landing(() => ownStagesAction(form({ brand: BRAND })));
    expect(to.searchParams.get("error")).toBeNull();
    expect(to.searchParams.get("notice")).toContain("own stage list");
  });

  it("a copy platform email save that races another gets a plain message", async () => {
    create.mockRejectedValue(Object.assign(new Error("Unique constraint failed"), { code: "P2002" }));
    const to = await landing(() => saveCopyEmailAction(form({ brand: BRAND, subject: "S", body: "B", recipients: "" })));
    expect(to.searchParams.get("error")).toBe("Someone else just saved the same thing. Reload the page to see it.");
  });
});
