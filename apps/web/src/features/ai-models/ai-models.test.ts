import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ADMIN_NAV, isAdminNavGroup } from "@/features/navigation/admin-nav";
import { AI_FEATURES, featureInfo, isLocked, validModelId } from "./features";
import { failRate, formatMs, formatUsd, pickDays } from "./format";
import { requestPreview, withoutNul } from "./telemetry";

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "node_modules" ? [] : sources(path);
    return /\.tsx?$/.test(name) && !name.endsWith(".test.ts") ? [path] : [];
  });
}

describe("AI Models: every AI call names a listed feature", () => {
  const CALL = /\b(runStructured|runStructuredOpenRouter|runText|streamText|runChat)(<[^()]*?>)?\(\{([\s\S]{0,200})/g;
  const files = sources(SRC).filter((file) => readFileSync(file, "utf8").includes("@pubcommand/ai"));

  it("finds a feature id on each call and lists it on the AI Models page", () => {
    const problems: string[] = [];
    const used = new Set<string>();
    for (const file of files) {
      for (const match of readFileSync(file, "utf8").matchAll(CALL)) {
        const id = /feature: "([^"]+)"/.exec(match[3]!)?.[1];
        // The Promo Model readers put the feature on the call object they build first (checked below).
        if (!id && file.endsWith("promo-model/readers/run.ts") && match[3]!.trimStart().startsWith("...call")) continue;
        if (!id) problems.push(`${relative(SRC, file)}: a ${match[1]} call has no feature id`);
        else if (!AI_FEATURES.some((f) => f.id === id)) problems.push(`${relative(SRC, file)}: feature "${id}" is not in AI_FEATURES`);
        else used.add(id);
      }
    }
    expect(problems).toEqual([]);
    // The readers build their call object first; writing assist wraps runText.
    expect(readFileSync(join(SRC, "features/promo-model/readers/run.ts"), "utf8")).toContain('feature: "promo-model.reader"');
    expect(readFileSync(join(SRC, "features/calendar/actions.ts"), "utf8")).toContain('feature: "editorial.writing-assist"');
    expect(used.size).toBeGreaterThan(20);
  });

  it("has unique ids and plain labels", () => {
    expect(new Set(AI_FEATURES.map((f) => f.id)).size).toBe(AI_FEATURES.length);
    expect(featureInfo("nope").label).toBe("nope");
    expect(featureInfo("other").label).toContain("Other");
    expect(isLocked("promo-model.reader")).toBe(true);
    expect(isLocked("brain-chat.chat")).toBe(false);
  });
});

describe("AI Models helpers", () => {
  it("accepts Claude and OpenRouter model ids only", () => {
    for (const ok of ["claude-sonnet-5-5", "anthropic/claude-opus-5.5", "google/gemini-4-hydrogen", "openai/gpt-6:online"]) expect(validModelId(ok)).toBe(true);
    for (const bad of ["", "claude sonnet", "a/b/c", "https://x.y", "x".repeat(121), "../etc"]) expect(validModelId(bad)).toBe(false);
  });

  it("formats speed, cost and failure rates", () => {
    expect(formatMs(850)).toBe("850 ms");
    expect(formatMs(4321)).toBe("4.3 s");
    expect(formatMs(65_000)).toBe("65 s");
    expect(formatMs(null)).toBe("—");
    expect(formatUsd(0.0042)).toBe("$0.0042");
    expect(formatUsd(12.345)).toBe("$12.35");
    expect(failRate(0, 0)).toBe("—");
    expect(failRate(400, 1)).toBe("<1%");
    expect(failRate(10, 3)).toBe("30%");
    expect(pickDays("30")).toBe(30);
    expect(pickDays("x")).toBe(7);
  });

  it("strips NUL characters Postgres refuses, and builds list previews", () => {
    expect(withoutNul({ a: "x\u0000y", b: ["\u0000"], c: 3, d: null })).toEqual({ a: "xy", b: [""], c: 3, d: null });
    expect(requestPreview({ kind: "stream", system: "s", input: [{ type: "text", text: "Hello   there" }, { type: "file", kind: "pdf", bytes: 3 }] })).toBe("Hello there [pdf]");
    expect(requestPreview({ kind: "text", system: "s", prompt: "y".repeat(500) })).toHaveLength(160);
  });

  it("keeps only numbers for features with contact details, and Claude only where files or web search are sent", () => {
    for (const id of ["testimonials.review", "forms.summary", "intel.email-read", "ispy.brain"]) expect(featureInfo(id).noCopy).toBe(true);
    for (const id of ["promos.analyze", "packager.research", "brain-chat.chat"]) expect(featureInfo(id).claudeOnly).toBe(true);
  });

  it("is in the console menu under Admin Settings for staff who manage apps", () => {
    const group = ADMIN_NAV.find((entry) => isAdminNavGroup(entry) && entry.id === "platform");
    expect(group && isAdminNavGroup(group) ? group.children.map((c) => c.href) : []).toContain("/ai-models");
  });
});
