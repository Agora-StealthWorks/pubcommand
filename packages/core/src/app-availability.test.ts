import { describe, expect, it } from "vitest";
import {
  isGloballyDisabled,
  nichesWithOwnDefaults,
  parseDefaultAppsByNiche,
  parseDisabledApps,
  startingApps,
  withAppDisabled,
} from "./app-availability";
import { appAccessSummary, effectiveModuleIds, moduleAllowed, superAdminModuleIds } from "./entitlements";

describe("apps disabled for everyone", () => {
  it("reads the stored list, ignoring junk and the always-on Settings module", () => {
    expect(parseDisabledApps({ disabled: ["forms", "forms", 3, "settings", "charts"] })).toEqual(["charts", "forms"]);
    expect(parseDisabledApps(null)).toEqual([]);
    expect(parseDisabledApps(["forms"])).toEqual([]);
    expect(parseDisabledApps({ disabled: "forms" })).toEqual([]);
  });

  it("switches one app off and back on, never Settings", () => {
    expect(withAppDisabled(["forms"], "charts", true)).toEqual(["charts", "forms"]);
    expect(withAppDisabled(["charts", "forms"], "forms", false)).toEqual(["charts"]);
    expect(withAppDisabled([], "settings", true)).toEqual([]);
    expect(isGloballyDisabled("forms", ["forms"])).toBe(true);
    expect(isGloballyDisabled("settings", ["settings"])).toBe(false);
  });

  it("beats the plan, a staff ALLOWED override and the org's own switch", () => {
    const input = {
      planModuleIds: ["forms", "editorial"],
      overrides: { forms: "ALLOWED" as const, charts: "ALLOWED" as const },
      toggles: { forms: true },
      disabledModuleIds: ["forms", "charts"],
    };
    expect(moduleAllowed("forms", input)).toBe(false);
    expect(moduleAllowed("charts", input)).toBe(false);
    expect(effectiveModuleIds(input)).toEqual(["editorial", "settings"]);
    expect(superAdminModuleIds(["forms", "editorial", "charts", "wiki"], input)).toEqual(["editorial", "settings", "wiki"]);
    expect(appAccessSummary("forms", input)).toMatchObject({ allowed: false, globallyDisabled: true, onPlan: true });
  });

  it("changes nothing when no app is disabled", () => {
    const input = { planModuleIds: ["forms"], overrides: {}, toggles: {} };
    expect(effectiveModuleIds(input)).toEqual(["forms", "settings"]);
    expect(effectiveModuleIds({ ...input, disabledModuleIds: [] })).toEqual(["forms", "settings"]);
  });
});

describe("default apps by niche", () => {
  it("uses each niche's own list, falling back to General", () => {
    const value = { byNiche: { general: ["editorial"], health: ["knowledge"] } };
    expect(parseDefaultAppsByNiche(value)).toEqual({ finance: ["editorial"], health: ["knowledge"], general: ["editorial"] });
    expect(nichesWithOwnDefaults(value).sort()).toEqual(["general", "health"]);
  });

  it("treats the older single list as General for every niche", () => {
    expect(parseDefaultAppsByNiche({ enabled: ["forms"] })).toEqual({ finance: ["forms"], health: ["forms"], general: ["forms"] });
    expect(nichesWithOwnDefaults({ enabled: ["forms"] })).toEqual(["general"]);
  });

  it("is null for every niche when nothing is saved", () => {
    expect(parseDefaultAppsByNiche(undefined)).toEqual({ finance: null, health: null, general: null });
    expect(parseDefaultAppsByNiche({ byNiche: { finance: "x" } })).toEqual({ finance: null, health: null, general: null });
  });

  it("starts a new organization with its niche's apps on the plan, minus apps disabled for everyone", () => {
    const defaultsByNiche = parseDefaultAppsByNiche({ byNiche: { finance: ["editorial", "charts", "forms"] } });
    expect(startingApps({ niche: "finance", planModuleIds: ["editorial", "forms", "wiki"], defaultsByNiche, disabled: ["forms"] })).toEqual(["editorial"]);
    expect(startingApps({ niche: "health", planModuleIds: ["editorial", "forms"], defaultsByNiche, disabled: ["forms"] })).toEqual(["editorial"]);
  });
});
