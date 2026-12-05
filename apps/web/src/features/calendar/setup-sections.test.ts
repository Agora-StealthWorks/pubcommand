import { describe, expect, it } from "vitest";
import { calendarSetupHref, isCalendarSetupSection, setupRedirect } from "./setup-sections";

describe("Calendar setup in Settings → Calendar", () => {
  it("sends the old /editorial/setup addresses to the matching section", () => {
    expect(setupRedirect({})).toBe("/settings/calendar?section=publications");
    expect(setupRedirect({ tab: "general" })).toBe("/settings/calendar?section=publications");
    expect(setupRedirect({ tab: "links" })).toBe("/settings/calendar?section=links");
    expect(setupRedirect({ tab: "options" })).toBe("/settings/calendar?section=options");
    expect(setupRedirect({ tab: "emails" })).toBe("/settings/calendar?section=emails");
    expect(setupRedirect({ tab: "trash" })).toBe("/settings/calendar?section=trash");
    expect(setupRedirect({ tab: "nonsense" })).toBe("/settings/calendar?section=publications");
    expect(setupRedirect({ tab: "trash", notice: "Restored." })).toBe("/settings/calendar?section=trash&notice=Restored.");
  });

  it("builds section links", () => {
    expect(calendarSetupHref("options", "event.stage")).toBe("/settings/calendar?section=options#event.stage");
    expect(isCalendarSetupSection("trash")).toBe(true);
    expect(isCalendarSetupSection("schedules")).toBe(false);
  });
});
