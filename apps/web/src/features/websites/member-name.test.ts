import { describe, expect, it } from "vitest";
import { cleanAvatarColor, defaultDisplayName, displayNameProblem, displayNameRetryAt, splitName } from "./member-name";

describe("display names", () => {
  it("accepts letters, numbers, spaces and . ' -", () => {
    expect(displayNameProblem("Jane D.")).toBeNull();
    expect(displayNameProblem("O'Brien-Smith 2")).toBeNull();
    expect(displayNameProblem("José Ñúñez")).toBeNull();
  });
  it("refuses bad length and characters", () => {
    expect(displayNameProblem("J")).toBe("display_name_invalid");
    expect(displayNameProblem("x".repeat(31))).toBe("display_name_invalid");
    expect(displayNameProblem("Jane <b>")).toBe("display_name_invalid");
    expect(displayNameProblem("jane@example")).toBe("display_name_invalid");
  });
  it("refuses staff-sounding and brand names", () => {
    expect(displayNameProblem("Site Admin")).toBe("display_name_reserved");
    expect(displayNameProblem("Ad.min")).toBe("display_name_reserved");
    expect(displayNameProblem("The Moderator")).toBe("display_name_reserved");
    expect(displayNameProblem("Mod Jim")).toBe("display_name_reserved");
    expect(displayNameProblem("Your Host")).toBe("display_name_reserved");
    expect(displayNameProblem("Support Team")).toBe("display_name_reserved");
    expect(displayNameProblem("staff")).toBe("display_name_reserved");
    expect(displayNameProblem("Free Market Fan", ["Free Market Society", "FMS"])).toBeNull();
    expect(displayNameProblem("FreeMarketSociety Bob", ["Free Market Society"])).toBe("display_name_reserved");
  });
  it("does not refuse ordinary names that contain mod or host", () => {
    expect(displayNameProblem("Modern Mike")).toBeNull();
    expect(displayNameProblem("Hostetler")).toBeNull();
  });
  it("allows one change a day", () => {
    const now = new Date("2026-12-09T12:00:00Z");
    expect(displayNameRetryAt(null, now)).toBeNull();
    expect(displayNameRetryAt(new Date("2026-12-08T11:00:00Z"), now)).toBeNull();
    expect(displayNameRetryAt(new Date("2026-12-09T10:00:00Z"), now)?.toISOString()).toBe("2026-12-10T10:00:00.000Z");
  });
});

describe("names", () => {
  it("splits one name field into first and last", () => {
    expect(splitName("Jane")).toEqual({ firstName: "Jane", lastName: "" });
    expect(splitName("  Jane  van Dyke ")).toEqual({ firstName: "Jane", lastName: "van Dyke" });
    expect(defaultDisplayName("Jane van Dyke")).toBe("Jane V.");
    expect(defaultDisplayName("Jane")).toBe("Jane");
  });
  it("cleans colours", () => {
    expect(cleanAvatarColor("#AABBCC")).toBe("#aabbcc");
    expect(cleanAvatarColor("")).toBeNull();
    expect(cleanAvatarColor("red")).toBeUndefined();
  });
});
