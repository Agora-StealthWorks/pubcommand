import { describe, expect, it } from "vitest";
import { groupByFunnel, sectionOrder } from "../../../../../modules/pubsetup/groups";
import { bucketOfPromoType, resolvePromoType } from "../promo-model/registry-core";
import { bucketOf } from "../promo-model/pipeline";
import {
  DEFAULT_PUBLICATION_TYPES,
  isUngradedType,
  keyFromLabel,
  modelBucketOf,
  moveKey,
  parseTypeInput,
  pickerTypes,
  typeLabel,
  ungradedReason,
  type PublicationType,
} from "./core";

/** The publication types list (pure): labels, Promo Model groups, form validation, order, and the wiki sections. */

const types: PublicationType[] = [
  ...DEFAULT_PUBLICATION_TYPES,
  { key: "legacy", label: "Legacy", modelGroup: "front_end", position: 3, archivedAt: new Date("2026-12-01") },
  { key: "free_trial", label: "Free trial", modelGroup: "none", position: 4, archivedAt: null },
];

describe("publication types", () => {
  it("seeds Front-end, Back-end and Pro, with Pro its own group", () => {
    expect(DEFAULT_PUBLICATION_TYPES.map((t) => [t.key, t.label, t.modelGroup])).toEqual([
      ["front_end", "Front-end", "front_end"],
      ["back_end", "Back-end", "back_end"],
      ["pro", "Pro", "own"],
    ]);
  });

  it("labels keys, including unknown ones", () => {
    expect(typeLabel(types, "pro")).toBe("Pro");
    expect(typeLabel(types, "front_end")).toBe("Front-end");
    expect(typeLabel(types, "high_ticket")).toBe("High ticket");
    expect(typeLabel(types, null)).toBe("—");
  });

  it("maps types to the Promo Model's two buckets; Pro is never front-end", () => {
    expect(modelBucketOf(types, "front_end")).toBe("front_end");
    expect(modelBucketOf(types, "back_end")).toBe("back_end");
    expect(modelBucketOf(types, "pro")).toBeNull();
    expect(modelBucketOf(types, "legacy")).toBe("front_end");
    expect(isUngradedType(types, "pro")).toBe(true);
    expect(isUngradedType(types, "free_trial")).toBe(true);
    expect(isUngradedType(types, "front_end")).toBe(false);
    expect(ungradedReason(types, "pro")).toBe("Not graded yet: the Promo Model grades only Front-end and Back-end promos.");
    expect(ungradedReason(types, "back_end")).toBeNull();
  });

  it("offers live types in order, plus the record's own archived type", () => {
    expect(pickerTypes(types).map((t) => t.key)).toEqual(["front_end", "back_end", "pro", "free_trial"]);
    expect(pickerTypes(types, "legacy").map((t) => t.key)).toEqual(["front_end", "back_end", "pro", "legacy", "free_trial"]);
  });

  it("validates form input against the list", () => {
    expect(parseTypeInput(types, "pro")).toEqual({ key: "pro" });
    expect(parseTypeInput(types, "Pro")).toEqual({ key: "pro" });
    expect(parseTypeInput(types, "Front-end")).toEqual({ key: "front_end" });
    expect(parseTypeInput(types, "")).toEqual({ key: null });
    expect(parseTypeInput(types, "mid_tier")).toEqual({ error: expect.stringContaining("is not a publication type") });
    // An archived type: refused for new choices, kept on the record that has it.
    expect(parseTypeInput(types, "legacy")).toHaveProperty("error");
    expect(parseTypeInput(types, "legacy", "legacy")).toEqual({ key: "legacy" });
  });

  it("makes keys from names and moves types up and down", () => {
    expect(keyFromLabel("Pro Plus")).toBe("pro_plus");
    expect(keyFromLabel("  2nd  Tier! ")).toBe("nd_tier");
    expect(keyFromLabel("123")).toBe("");
    expect(moveKey(DEFAULT_PUBLICATION_TYPES, "pro", -1)).toEqual(["front_end", "pro", "back_end"]);
    expect(moveKey(DEFAULT_PUBLICATION_TYPES, "front_end", -1)).toEqual(["front_end", "back_end", "pro"]);
  });
});

describe("promos of a Pro publication", () => {
  const promo = (bucket: string | null, bucketSource: string | null, promoType: string | null = null) => ({ bucket, bucketSource, promoType });

  it("get no bucket (never front-end), whatever staff or the Analyzer said", () => {
    expect(resolvePromoType(promo(null, null, "Front-end"), "pro", types)).toEqual({ bucket: null, source: "publication" });
    expect(resolvePromoType(promo("front_end", "staff"), "pro", types)).toEqual({ bucket: null, source: "publication" });
    expect(resolvePromoType(promo("front_end", "jev"), "pro", types)).toEqual({ bucket: null, source: "publication" });
    expect(resolvePromoType(promo(null, null), "free_trial", types)).toEqual({ bucket: null, source: "publication" });
  });

  it("leave front-end and back-end publications exactly as before", () => {
    expect(resolvePromoType(promo(null, null, "Backend"), "front_end", types)).toEqual({ bucket: "front_end", source: "publication" });
    expect(resolvePromoType(promo("back_end", "staff"), "front_end", types)).toEqual({ bucket: "back_end", source: "staff" });
    expect(resolvePromoType(promo(null, null, "Backend VSL"), null, types)).toEqual({ bucket: "back_end", source: "promo_type" });
    // An archived type keeps its grading.
    expect(resolvePromoType(promo(null, null), "legacy", types)).toEqual({ bucket: "front_end", source: "publication" });
  });

  it("are not bucketed from their Analyzer type once resolved", () => {
    expect(bucketOfPromoType("Front-end")).toBe("front_end");
    expect(bucketOf({ bucket: null, bucketSource: "publication", promoType: "Front-end" })).toBeNull();
    expect(bucketOf({ bucket: null, bucketSource: null, promoType: "Front-end" })).toBe("front_end");
    expect(bucketOf({ bucket: "back_end", bucketSource: "publication", promoType: "Front-end" })).toBe("back_end");
  });
});

describe("wiki sections by publication type", () => {
  const sectionTypes = DEFAULT_PUBLICATION_TYPES.map((t) => ({ key: t.key, label: t.label }));

  it("gives Pro its own section right after Back-end", () => {
    const pubs = [
      { name: "Insider", tier: "Front-end" },
      { name: "Elite", tier: "Back-end" },
      { name: "Pro Trader", tier: "High-ticket", publicationType: "pro" },
      { name: "Pro Alerts", pubType: "Alert service", publicationType: "pro" },
      { name: "Vault", tier: "High-ticket" },
      { name: "No tier", publicationType: "back_end" },
    ];
    const groups = groupByFunnel(pubs, sectionTypes);
    expect(groups.map((g) => g.label)).toEqual(["Front-end", "Back-end", "Pro", "High-ticket"]);
    expect(groups.find((g) => g.label === "Pro")!.items.map((p) => p.name)).toEqual(["Pro Alerts", "Pro Trader"]);
    expect(groups.find((g) => g.label === "Back-end")!.items.map((p) => p.name)).toEqual(["Elite", "No tier"]);
  });

  it("follows the list's order and names", () => {
    const order = sectionOrder([{ key: "front_end", label: "Acquisition" }, { key: "pro", label: "Pro" }, { key: "back_end", label: "Back-end" }, { key: "vip", label: "VIP" }]).map((s) => s.label);
    expect(order).toEqual(["Free newsletters", "Text letters & alerts", "Acquisition", "Pro", "Mid-tier", "Back-end", "VIP", "High-ticket", "Lifetime / bundles", "Bonus / complimentary", "Other"]);
  });

  it("is unchanged without the list or a registry type", () => {
    expect(groupByFunnel([{ name: "A", tier: "Mid-tier", publicationType: "pro" }]).map((g) => g.key)).toEqual(["mid"]);
  });
});
