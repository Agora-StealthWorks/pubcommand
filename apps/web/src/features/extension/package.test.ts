import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { extensionRedirect, extensionState } from "./connect";
import { buildExtensionZip, EXTENSION_NAME } from "./package";
import { hashExtensionToken } from "./tokens";

describe("PubCommand Extension", () => {
  const zip = unzipSync(buildExtensionZip({ apiBase: "https://app.pubcommand.com" }));
  const file = (name: string) => strFromU8(zip[`pubcommand-extension/${name}`]!);

  it("is a Manifest V3 extension named PubCommand Extension, with the PubCommand icon and a popup", () => {
    const manifest = JSON.parse(file("manifest.json"));
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.name).toBe(EXTENSION_NAME);
    expect(manifest.name).toBe("PubCommand Extension");
    expect(manifest.action.default_popup).toBe("popup.html");
    expect(manifest.icons["128"]).toBe("icon.png");
    expect([...zip["pubcommand-extension/icon.png"]!.slice(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
    expect(manifest.permissions).toEqual(["activeTab", "scripting", "storage", "identity"]);
    expect(manifest.host_permissions).toEqual(["https://app.pubcommand.com/*"]);
  });

  it("carries no key: people sign in from the extension", () => {
    for (const name of Object.keys(zip)) expect(strFromU8(zip[name]!).includes("pcx_")).toBe(false);
    expect(file("config.js")).toContain('API: "https://app.pubcommand.com"');
    expect(file("background.js")).toContain("launchWebAuthFlow");
    expect(file("background.js")).toContain("/extension/connect");
  });

  it("ships scripts that parse, with features as modules (VidRipper first)", () => {
    for (const name of ["background.js", "popup.js", "config.js", "features/vidripper.js"]) expect(() => new Function(file(name).replace(/^importScripts\(.*$/m, ""))).not.toThrow();
    expect(file("background.js")).toContain("importScripts('config.js', 'features/vidripper.js')");
    expect(file("features/vidripper.js")).toContain("self.PCFeatures.vidripper");
    expect(file("features/vidripper.js")).toContain("/api/extension/vidripper/capture");
    expect(file("popup.js")).toContain("FEATURE_PANELS");
    expect(file("popup.js")).toContain("Organization and brand");
  });

  it("only hands keys to a Chrome extension's own sign-in address", () => {
    expect(extensionRedirect("https://abcdefghijklmnopabcdefghijklmnop.chromiumapp.org/connected")).toBeTruthy();
    expect(extensionRedirect("https://evil.example.com/connected")).toBeNull();
    expect(extensionRedirect("https://abcdefghijklmnopabcdefghijklmnop.chromiumapp.org.evil.com/connected")).toBeNull();
    expect(extensionState("a1B2c3D4e5")).toBe("a1B2c3D4e5");
    expect(extensionState("x")).toBeNull();
  });

  it("stores only a hash of each key", () => {
    expect(hashExtensionToken("pcx_abc")).toMatch(/^[0-9a-f]{64}$/);
  });
});
