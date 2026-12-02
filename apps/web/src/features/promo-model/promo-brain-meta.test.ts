import { describe, expect, it } from "vitest";
import { SAMPLE_ANSWER } from "../../../../../modules/promo-studio/fixtures";
import { brainNoteV2, buildStored } from "../../../../../modules/promo-studio/stored";
import { buildRegistryIndex, promoBrainMetaOf } from "./registry-links";

/**
 * The analyzer's Brain notes name a promo's publisher, publication and gurus from its Publications registry links
 * (names and `registry:<type>:<id>` keys); typed or detected text is used only for a kind with no link.
 */
const index = buildRegistryIndex({
  publishers: [{ id: "pub-1", name: "Registry House", aliases: [], type: "INTERNAL", domains: [], linkedOrganizationId: null }],
  publications: [{ id: "pubn-1", publisherId: "pub-1", name: "Registry Letter", aliases: [], code: "RGL", funnel: "front_end", guruIds: ["guru-1"] }],
  gurus: [{ id: "guru-1", name: "Registry Guru", aliases: [], publisherId: "pub-1", publicationIds: ["pubn-1"] }],
});
const detected = { publisher: "AI Guessed House", gurus: ["AI Guessed Guru"], product: "AI Guessed Letter" };
const unlinked = { publisher: null, gurus: [], product: null, publisherRefId: null, publicationRefId: null, guruLinks: [] };

describe("promoBrainMetaOf", () => {
  it("names the linked records and their registry ids, never the detected text", () => {
    const meta = promoBrainMetaOf(index, { ...unlinked, publisherRefId: "pub-1", publicationRefId: "pubn-1", guruLinks: [{ guruId: "guru-1", role: "guru" }] }, detected);
    expect(meta).toEqual({
      publisher: "Registry House",
      gurus: ["Registry Guru"],
      product: "Registry Letter (RGL)",
      registry: "publisher `registry:publisher:pub-1`, publication `registry:publication:pubn-1`, guru `registry:guru:guru-1`",
    });
  });

  it("falls back to legacy text, then detected text, only for a kind with no link", () => {
    expect(promoBrainMetaOf(index, unlinked, detected)).toEqual({ publisher: "AI Guessed House", gurus: ["AI Guessed Guru"], product: "AI Guessed Letter", registry: null });
    expect(promoBrainMetaOf(index, { ...unlinked, publisher: "Old Text House" }, detected).publisher).toBe("Old Text House");
    const partly = promoBrainMetaOf(index, { ...unlinked, publisherRefId: "pub-1" }, detected);
    expect(partly).toEqual({ publisher: "Registry House", gurus: ["AI Guessed Guru"], product: "AI Guessed Letter", registry: "publisher `registry:publisher:pub-1`" });
    // A link to a record the organization cannot see shows nothing, never the text.
    expect(promoBrainMetaOf(index, { ...unlinked, publisherRefId: "hidden", publicationRefId: "hidden" }, detected)).toMatchObject({ publisher: null, product: null, registry: null });
  });

  it("an unlinked kind shows its open review text, marked, before the detected text", () => {
    const unlinkedTexts = { publisher: ["Review House"], publication: ["Review Letter"], guru: ["Review Guru", "Second Name"] };
    expect(promoBrainMetaOf(index, { ...unlinked, publisher: "Old Text House" }, { ...detected, unlinked: unlinkedTexts })).toEqual({
      publisher: "Review House (unlinked)",
      gurus: ["Review Guru (unlinked)", "Second Name (unlinked)"],
      product: "Review Letter (unlinked)",
      registry: null,
    });
    // A linked kind never shows review text.
    const linked = promoBrainMetaOf(index, { ...unlinked, publisherRefId: "pub-1" }, { ...detected, unlinked: unlinkedTexts });
    expect(linked.publisher).toBe("Registry House");
  });

  it("a copywriter link is not a guru: the editor still falls back to text", () => {
    const meta = promoBrainMetaOf(index, { ...unlinked, guruLinks: [{ guruId: "guru-1", role: "copywriter" }] }, detected);
    expect(meta.gurus).toEqual(["AI Guessed Guru"]);
    expect(meta.registry).toBeNull();
    expect(promoBrainMetaOf(index, { ...unlinked, gurus: ["Legacy Guru"], guruLinks: [{ guruId: "guru-1", role: "copywriter" }] }, detected).gurus).toEqual(["Legacy Guru"]);
  });

  it("puts the registry ids in the review note", () => {
    const stored = buildStored({ raw: SAMPLE_ANSWER, finished: true, visual: false, matches: [] });
    const meta = promoBrainMetaOf(index, { ...unlinked, publisherRefId: "pub-1", publicationRefId: "pubn-1", guruLinks: [{ guruId: "guru-1", role: "guru" }] }, detected);
    const note = brainNoteV2({ title: "Morning Habit", brandName: "Vital", stored, fk: null, meta });
    expect(note.body).toContain("- Publisher: Registry House");
    expect(note.body).toContain("- Editor: Registry Guru");
    expect(note.body).toContain("- Product: Registry Letter (RGL)");
    expect(note.body).toContain("- Publications registry: publisher `registry:publisher:pub-1`");
    expect(note.body).not.toContain("AI Guessed");
  });
});
