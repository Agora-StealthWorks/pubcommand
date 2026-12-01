import { describe, expect, it } from "vitest";
import { isModelVersion, loadModelArtifact, MODEL_VERSIONS, PRODUCTION_MODEL_VERSION } from "./artifacts";

describe("promo model artifacts by version", () => {
  it("production still scores with v1", async () => {
    expect(PRODUCTION_MODEL_VERSION).toBe("v1");
    expect((await loadModelArtifact()).version).toBe("v1");
  });

  it("offers v1.1 (refitted on the API reader's answers) when asked for it", async () => {
    expect(MODEL_VERSIONS).toEqual(["v1", "v1.1"]);
    const v11 = await loadModelArtifact("v1.1");
    expect(v11.version).toBe("v1.1");
    expect(v11.weights).toEqual((await loadModelArtifact("v1")).weights);
    expect(await loadModelArtifact("v1.1")).toBe(v11);
  });

  it("rejects an unknown version", async () => {
    expect(isModelVersion("v2")).toBe(false);
    expect(isModelVersion("toString")).toBe(false);
    await expect(loadModelArtifact("v2" as never)).rejects.toThrow(/Unknown promo model version/);
  });
});
