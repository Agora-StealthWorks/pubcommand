import { describe, expect, it } from "vitest";
import { readIdeaForm, shownStatus, IDEA_BODY_MAX } from "./ideas";
import {
  cleanRecipients,
  displayDate,
  effectivePlatformTemplate,
  mergePlatformText,
  missingForSend,
  platformDocLines,
  platformFilename,
  readPlatformForm,
  readSections,
  startStage,
  EMPTY_SECTIONS,
} from "./platform";

const U1 = "11111111-1111-4111-8111-111111111111";
const U2 = "22222222-2222-4222-8222-222222222222";

function form(values: Record<string, string | string[]>) {
  return {
    get: (key: string) => (Array.isArray(values[key]) ? values[key][0] : values[key]),
    getAll: (key: string) => (Array.isArray(values[key]) ? values[key] : values[key] === undefined ? [] : [values[key]]),
  };
}

describe("big ideas", () => {
  it("needs a title and keeps ids only when they are uuids", () => {
    expect(readIdeaForm(() => "").error).toBe("Give the idea a title.");
    const { value, error } = readIdeaForm((key) => ({ title: "  Grid squeeze ", body: "Body", publicationId: "not-an-id", status: "bogus" })[key]);
    expect(error).toBeNull();
    expect(value).toEqual({ title: "Grid squeeze", body: "Body", publicationId: null, status: "new" });
  });

  it("refuses a body over the limit instead of cutting it silently", () => {
    const { error } = readIdeaForm((key) => ({ title: "T", body: "x".repeat(IDEA_BODY_MAX + 1) })[key]);
    expect(error).toMatch(/under 2,000/);
  });

  it("shows Platform created once a platform was sent", () => {
    expect(shownStatus("parked", true)).toBe("platform");
    expect(shownStatus("exploring", false)).toBe("exploring");
    expect(shownStatus("weird", false)).toBe("new");
  });
});

describe("copy platform form", () => {
  it("reads the MTARIX fields, one bonus report per line, unique guru ids", () => {
    const f = form({
      workingTitle: " The $7 Trillion Grid ",
      publicationId: U1,
      platformDate: "2026-12-04",
      guruIds: [U2, U2, "nope"],
      copywriterUserId: U1,
      premise: "Power, not chips.",
      bonusReports: "Report A\n\n Report B \n",
      catalystDate: "2026-02-30",
      cubDate: "2027-01-15",
    });
    const input = readPlatformForm(f.get, f.getAll);
    expect(input.workingTitle).toBe("The $7 Trillion Grid");
    expect(input.guruIds).toEqual([U2]);
    expect(input.sections.bonusReports).toEqual(["Report A", "Report B"]);
    expect(input.sections.catalystDate).toBe(""); // not a real date
    expect(input.sections.cubDate).toBe("2027-01-15");
    expect(input.sections.copywriterUserId).toBe(U1);
  });

  it("drops unknown keys from stored JSON", () => {
    expect(readSections({ premise: "x", evil: "y", copywriterUserId: "1" })).toEqual({ ...EMPTY_SECTIONS, premise: "x" });
    expect(readSections(null)).toEqual(EMPTY_SECTIONS);
  });

  it("lists what is missing before a first send, and less for a new version", () => {
    expect(missingForSend({ workingTitle: "", publicationId: null, sections: EMPTY_SECTIONS, hasProject: false })).toEqual([
      "Copywriter",
      "Promo title",
      "Publication",
      "Premise / What is the big idea?",
    ]);
    expect(missingForSend({ workingTitle: null, publicationId: null, sections: { ...EMPTY_SECTIONS, outsideCopywriterGuruId: U2, premise: "p" }, hasProject: true })).toEqual([]);
  });
});

describe("copy platform email", () => {
  it("falls back to the default template and merges fields", () => {
    const t = effectivePlatformTemplate({ subject: " ", body: null, recipients: ["A@x.com", "bad"] });
    expect(t.recipients).toEqual(["a@x.com"]);
    const subject = mergePlatformText(t.subject, { promoTitle: "Grid", publication: "XAI", version: "" });
    expect(subject).toBe("Copy platform: Grid (XAI)");
    expect(mergePlatformText("a\n\n\n\nb {{unknown}}", {})).toBe("a\n\nb");
    // Empty values: no "()" and no bare "Label:" lines.
    expect(mergePlatformText("Copy platform: {{promoTitle}} ({{publication}}) {{version}}", { promoTitle: "Grid", publication: "", version: "" })).toBe("Copy platform: Grid");
    expect(mergePlatformText("Promo: {{promoTitle}}\nFormat: {{format}}\nThe big idea:", { promoTitle: "Grid", format: "" })).toBe("Promo: Grid\nThe big idea:");
  });

  it("cleans recipient lists", () => {
    expect(cleanRecipients("a@x.com, b@y.org; a@x.com\n<c@z.io> nope")).toEqual({ valid: ["a@x.com", "b@y.org", "c@z.io"], invalid: ["nope"] });
  });
});

describe("the Word document and file name", () => {
  it("follows the MTARIX order", () => {
    const lines = platformDocLines({ date: "December 4, 2026", copywriter: "Jenna", promoTitle: "Grid", publication: "XAI", format: "VSL", gurus: ["Matt McCall"], sections: { ...EMPTY_SECTIONS, premise: "Big", bonusReports: ["B1"] } });
    expect(lines[0]).toEqual({ kind: "title", text: "COPY PLATFORM" });
    const headings = lines.filter((l) => l.kind === "heading").map((l) => (l as { text: string }).text);
    expect(headings).toEqual(["Premise/What is the big idea?", "Investment(s)", "Fulfillment Reports", "The Offer", "Important Notes"]);
    expect(lines).toContainEqual({ kind: "field", label: "Bonus report 1", value: "B1" });
    expect(lines).toContainEqual({ kind: "bullet", label: "CUB date", text: "—" });
  });

  it("makes safe file names and readable dates", () => {
    expect(platformFilename('Grid: "AI" / power?', 2)).toBe("Copy platform - Grid AI power v2.docx");
    expect(platformFilename("", 1)).toBe("Copy platform - Promo.docx");
    expect(displayDate("2026-07-22")).toBe("July 22, 2026");
    expect(displayDate("nope")).toBe("");
  });
});

describe("start stage", () => {
  it("prefers the Copy platform stage, else the first open stage", () => {
    const stages = [
      { id: "b", name: "Committed", sortOrder: 2, isClosed: false, isLaunch: false },
      { id: "a", name: "Idea", sortOrder: 1, isClosed: false, isLaunch: false },
      { id: "c", name: "copy platform", sortOrder: 3, isClosed: false, isLaunch: false },
    ];
    expect(startStage(stages)?.id).toBe("c");
    expect(startStage(stages.slice(0, 2))?.id).toBe("a");
    expect(startStage([{ id: "z", name: "Done", sortOrder: 1, isClosed: true, isLaunch: false }])).toBeNull();
  });

  it("never picks the launch stage, even when it is named Copy platform or comes first", () => {
    expect(startStage([{ id: "l", name: "Copy platform", sortOrder: 1, isClosed: false, isLaunch: true }, { id: "w", name: "Writing", sortOrder: 2, isClosed: false, isLaunch: false }])?.id).toBe("w");
    expect(startStage([{ id: "l", name: "Launch", sortOrder: 1, isClosed: false, isLaunch: true }])).toBeNull();
  });
});
