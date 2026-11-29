import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { buildExtensionZip, hashCaptureToken, TOKEN_PREFIX } from "./extension";

describe("VidRipper Chrome extension", () => {
  const zip = unzipSync(buildExtensionZip({ apiBase: "https://mta.pubcommand.com", token: `${TOKEN_PREFIX}abc`, label: "Monument Traders Alliance" }));

  it("is a Manifest V3 extension allowed to call only its own PubCommand host", () => {
    const manifest = JSON.parse(strFromU8(zip["vidripper-extension/manifest.json"]!));
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.host_permissions).toEqual(["https://mta.pubcommand.com/*"]);
    expect(manifest.permissions).toEqual(["activeTab", "scripting", "tabs"]);
    expect(manifest.background.service_worker).toBe("background.js");
    expect(manifest.name.length).toBeLessThanOrEqual(45);
  });

  it("ships a background script that parses, posts to the capture API with its key, and finds players", () => {
    const code = strFromU8(zip["vidripper-extension/background.js"]!);
    expect(() => new Function(code)).not.toThrow();
    expect(code).toContain('const API = "https://mta.pubcommand.com"');
    expect(code).toContain('const TOKEN = "pcvr_abc"');
    expect(code).toContain("/api/intel/extension/capture");
    expect(code).toContain("wistia-player[media-id]");
    expect(code).toContain("vidalytics_embed_");
    expect(code).toContain("captureVisibleTab");
  });

  it("stores only a hash of each key", () => {
    expect(hashCaptureToken("pcvr_abc")).toMatch(/^[0-9a-f]{64}$/);
    expect(hashCaptureToken("pcvr_abc")).not.toContain("pcvr");
  });
});
