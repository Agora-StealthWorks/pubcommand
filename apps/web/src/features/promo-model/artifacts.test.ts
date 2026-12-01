import { describe, expect, it } from "vitest";
import { COUNTED_TRAITS, isModelVersion, loadModelArtifact, MODEL_VERSIONS, PRODUCTION_MODEL_VERSION } from "./artifacts";
import { FORMATTING_TRAITS } from "./factor-labels";

describe("promo model artifacts by version", () => {
  it("production scores new promos with v1.2", async () => {
    expect(PRODUCTION_MODEL_VERSION).toBe("v1.2");
    expect((await loadModelArtifact()).version).toBe("v1.2");
  });

  it("still loads v1 (frozen predictions) and v1.1 (the never-shipped API-reader refit)", async () => {
    expect(MODEL_VERSIONS).toEqual(["v1", "v1.1", "v1.2"]);
    const v1 = await loadModelArtifact("v1");
    const v11 = await loadModelArtifact("v1.1");
    expect(v1.version).toBe("v1");
    expect(v11.version).toBe("v1.1");
    expect(v11.weights).toEqual(v1.weights);
    expect(await loadModelArtifact("v1.1")).toBe(v11);
  });

  it("v1.2 is v1 without the formatting traits, with its five-period test", async () => {
    const [v1, v12] = await Promise.all([loadModelArtifact("v1"), loadModelArtifact("v1.2")]);
    expect(v12.weights).toEqual(v1.weights);
    expect(v12.droppedTraits).toHaveLength(16);
    expect(v12.parts.d.features).toEqual(v1.parts.d.features.filter((name) => !v12.droppedTraits!.includes(name)));
    expect(v12.parts.a.features).toEqual(v1.parts.a.features);
    expect(v12.validation?.mean.final).toBeGreaterThan(0.5);
    expect(v12.validation?.baseline.version).toBe("v1");
    expect(v12.validation?.cuts).toHaveLength(5);
  });

  it("the page's trait counts and hidden copy factors match the artifacts", async () => {
    for (const version of MODEL_VERSIONS) expect(COUNTED_TRAITS[version]).toBe((await loadModelArtifact(version)).parts.d.features.length);
    const v12 = await loadModelArtifact("v1.2");
    expect([...FORMATTING_TRAITS].map((key) => key.replace(/^traits\./, "")).sort()).toEqual([...v12.droppedTraits!].sort());
  });

  it("rejects an unknown version", async () => {
    expect(isModelVersion("v2")).toBe(false);
    expect(isModelVersion("toString")).toBe(false);
    await expect(loadModelArtifact("v2" as never)).rejects.toThrow(/Unknown promo model version/);
  });
});
