import { describe, expect, it } from "vitest";
import { brandToOpenVideo, shouldSwitchBrandForVideo } from "./video-brand";

const base = { currentBrandId: "banyan", brandIds: ["banyan", "money-and-markets"], limitedToBrandId: null };

describe("brandToOpenVideo", () => {
  it("switches to the capture's brand when it is another brand of the organization", () => {
    expect(brandToOpenVideo({ ...base, videoBrandId: "money-and-markets" })).toBe("money-and-markets");
  });

  it("does nothing when the capture is already in the current brand or does not exist", () => {
    expect(brandToOpenVideo({ ...base, videoBrandId: "banyan" })).toBeNull();
    expect(brandToOpenVideo({ ...base, videoBrandId: null })).toBeNull();
  });

  it("never switches to a brand outside the organization", () => {
    expect(brandToOpenVideo({ ...base, videoBrandId: "someone-else" })).toBeNull();
  });

  it("never switches a member limited to another brand", () => {
    expect(brandToOpenVideo({ ...base, videoBrandId: "money-and-markets", limitedToBrandId: "banyan" })).toBeNull();
    expect(brandToOpenVideo({ ...base, videoBrandId: "money-and-markets", limitedToBrandId: "money-and-markets" })).toBe("money-and-markets");
  });
});

describe("shouldSwitchBrandForVideo", () => {
  it("sends a capture of another brand of the organization to the brand switch", () => {
    expect(shouldSwitchBrandForVideo({ inConsole: false, existsInOrganization: true, switched: false })).toBe(true);
  });

  it("never switches again right after a switch, so a pinned brand (agent pass, dropped cookie) cannot loop", () => {
    expect(shouldSwitchBrandForVideo({ inConsole: false, existsInOrganization: true, switched: true })).toBe(false);
  });

  it("leaves the console and unknown captures alone", () => {
    expect(shouldSwitchBrandForVideo({ inConsole: true, existsInOrganization: true, switched: false })).toBe(false);
    expect(shouldSwitchBrandForVideo({ inConsole: false, existsInOrganization: false, switched: false })).toBe(false);
  });
});
