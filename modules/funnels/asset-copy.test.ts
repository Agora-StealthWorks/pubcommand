import { describe, expect, it } from "vitest";
import { remapAssetRefs, usedAssetIds } from "./asset-copy";

const OLD = "3bc1868f-769c-4c9d-b306-5f250a5cb5d4";
const NEW = "aa11bb22-cc33-4d44-8e55-ff6677889900";
const UNUSED = "11111111-2222-4333-8444-555555555555";

describe("copying a funnel's images", () => {
  it("finds the images a funnel actually uses", () => {
    const rows = [{ design: { header: { logoAssetId: OLD } } }, { bodyHtml: "<p>none</p>" }];
    expect(usedAssetIds(rows, [OLD, UNUSED])).toEqual([OLD]);
  });

  it("swaps ids in columns, nested blocks and rich text, and moves image paths to the new slug", () => {
    const map = new Map([[OLD, NEW]]);
    const source = {
      logoAssetId: OLD,
      offerBlocks: [{ type: "pricing", tiers: [{ imageAssetId: OLD, badgeImageAssetId: "", imageSrc: "https://cdn.example.com/a.png" }] }],
      bodyHtml: `<img src="/l/maha/asset/${OLD}?v=1">`,
      count: 3,
      off: null,
    };
    const copy = remapAssetRefs(source, map, "maha", "maha-copy");
    expect(copy.logoAssetId).toBe(NEW);
    expect(copy.offerBlocks[0]!.tiers[0]!.imageAssetId).toBe(NEW);
    expect(copy.offerBlocks[0]!.tiers[0]!.imageSrc).toBe("https://cdn.example.com/a.png");
    expect(copy.bodyHtml).toBe(`<img src="/l/maha-copy/asset/${NEW}?v=1">`);
    expect(copy.count).toBe(3);
    expect(copy.off).toBeNull();
    // The source is not changed.
    expect(source.logoAssetId).toBe(OLD);
  });

  it("leaves ids that are not images (or not copied) alone", () => {
    expect(remapAssetRefs({ smsFormId: UNUSED }, new Map([[OLD, NEW]]))).toEqual({ smsFormId: UNUSED });
  });
});
