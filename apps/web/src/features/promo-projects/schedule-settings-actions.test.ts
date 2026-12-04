import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Settings → Calendar → Publishing schedules → Save schedule: only people with Calendar settings, only for a brand
 * (never the organization default), and the save goes through savePublicationSchedule with the brand picked.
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

const BRAND = "11111111-1111-4111-8111-111111111111";
const PUB = "44444444-4444-4444-8444-444444444444";
const viewer = { organizationId: "22222222-2222-4222-8222-222222222222", actorId: "33333333-3333-4333-8333-333333333333", canStages: true };
let picked: { brandId: string | null; name: string } = { brandId: BRAND, name: "Brand" };
vi.mock("./settings-context", () => ({
  calendarSettingsContext: async () => viewer,
  settingsBrand: () => picked,
}));

const save = vi.fn();
vi.mock("../pubsetup/schedule", () => ({ savePublicationSchedule: (...args: unknown[]) => save(...args) }));

const { saveScheduleFromSettingsAction } = await import("./schedule-settings-actions");

async function landing(form: FormData): Promise<URL> {
  try {
    await saveScheduleFromSettingsAction(form);
  } catch (e) {
    if (e instanceof Redirect) return new URL(e.to, "https://x.test");
    throw e;
  }
  throw new Error("no redirect");
}

function form(values: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.set(k, v);
  return f;
}

describe("saveScheduleFromSettingsAction", () => {
  beforeEach(() => {
    save.mockReset();
    viewer.canStages = true;
    picked = { brandId: BRAND, name: "Brand" };
  });

  it("saves through savePublicationSchedule for the brand picked and lands back on the section", async () => {
    save.mockResolvedValue({ ok: true, summary: "Weekdays, Mon–Fri" });
    const url = await landing(form({ brand: BRAND, publicationId: PUB, kind: "weekdays" }));
    expect(save).toHaveBeenCalledWith({ organizationId: viewer.organizationId, brandId: BRAND, actorId: viewer.actorId }, PUB, expect.any(FormData));
    expect(url.pathname).toBe("/settings/calendar");
    expect(url.searchParams.get("brand")).toBe(BRAND);
    expect(url.searchParams.get("notice")).toContain("Weekdays, Mon–Fri");
    // The note shows on the publication's row, where the person is.
    expect(url.searchParams.get("at")).toBe(PUB);
    expect(url.hash).toBe(`#sched-${PUB}`);
  });

  it("keeps the editor open with the error when the schedule does not save", async () => {
    save.mockResolvedValue({ ok: false, error: "Pick at least one day." });
    const url = await landing(form({ brand: BRAND, publicationId: PUB }));
    expect(url.searchParams.get("error")).toBe("Pick at least one day.");
    expect(url.searchParams.get("edit")).toBe(PUB);
    expect(url.searchParams.get("at")).toBe(PUB);
    expect(url.hash).toBe(`#sched-${PUB}`);
  });

  it("a publication that is not in the brand goes back to the section, not to an editor", async () => {
    save.mockResolvedValue({ ok: false, error: "That publication no longer exists.", notFound: true });
    const url = await landing(form({ brand: BRAND, publicationId: PUB }));
    expect(url.searchParams.get("edit")).toBeNull();
    expect(url.searchParams.get("at")).toBe("schedules");
    expect(url.hash).toBe("#schedules");
  });

  it("refuses people without Calendar settings and the organization default", async () => {
    viewer.canStages = false;
    expect((await landing(form({ brand: BRAND, publicationId: PUB }))).searchParams.get("error")).toMatch(/admin/);
    viewer.canStages = true;
    picked = { brandId: null, name: "Organization default" };
    expect((await landing(form({ brand: "default", publicationId: PUB }))).searchParams.get("error")).toMatch(/brand/);
    expect(save).not.toHaveBeenCalled();
  });
});
