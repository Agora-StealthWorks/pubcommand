import { describe, expect, it } from "vitest";
import { placeTip } from "../ui/info-tip";
import { agreementBand, agreementSentence, describeReaders, findYardstick, isYardstick, PART_NAMES, versusYardstick } from "./labels";
import { DEFAULT_MODELS, PRODUCTION_READER, STORED, type PlaygroundModels } from "./models";

const DEEPSEEK = "deepseek/deepseek-v4-pro";
const NEON = "google/gemini-4-neon";
const mixed: PlaygroundModels = { r1: DEEPSEEK, r2: DEEPSEEK, opening: PRODUCTION_READER, h2h: PRODUCTION_READER };

describe("Playground labels in plain words", () => {
  it("names the readings and the readers without r1/r2/h2h", () => {
    expect(PART_NAMES.r1).toBe("Full reading (50 questions)");
    expect(PART_NAMES.h2h).toBe("Head-to-head judge");
    expect(describeReaders(DEFAULT_MODELS)).toBe("All readings: Claude Opus 5.5");
    expect(describeReaders(mixed)).toBe("Full, Second: DeepSeek V4 Pro · Opening, Judge: Claude Opus 5.5");
    expect(describeReaders({ r1: DEEPSEEK, r2: NEON, opening: NEON, h2h: NEON })).toBe("Full: DeepSeek V4 Pro · Second, Opening, Judge: Gemini 4 Neon");
    expect(describeReaders({ ...mixed, r2: STORED })).toContain("Second: Stored answers");
  });

  it("writes an agreement as a sentence", () => {
    expect(agreementSentence("r1", 0.65, 0.71, 0.65)).toBe("Full reading: High (0.65), 71% identical answers");
    expect(agreementSentence("r1", 0.34, 0.52, 0.65)).toBe("Full reading: Low (0.34), 52% identical answers");
    expect(agreementSentence("h2h", null, undefined, 0.8)).toBe("Head-to-head judge: —");
  });
});

describe("High / Medium / Low relative to the yardstick", () => {
  it("bands against the current reader's own number, not fixed lines", () => {
    expect(agreementBand(0.83, 0.82)).toBe("high"); // above the yardstick
    expect(agreementBand(0.62, 0.65)).toBe("high"); // within 0.05
    expect(agreementBand(0.55, 0.65)).toBe("medium");
    expect(agreementBand(0.42, 0.65)).toBe("low");
    expect(agreementBand(0.34, 0.65)).toBe("low");
    // The same 0.55 is High next to a low yardstick.
    expect(agreementBand(0.55, 0.57)).toBe("high");
  });

  it("falls back to fixed lines without a yardstick, and shows nothing for no number", () => {
    expect(agreementBand(0.65, null)).toBe("high");
    expect(agreementBand(0.45)).toBe("medium");
    expect(agreementBand(0.2, undefined)).toBe("low");
    expect(agreementBand(null, 0.65)).toBeNull();
  });

  it("says similar within 0.05, otherwise lower or higher", () => {
    expect(versusYardstick(0.69, 0.71)).toBe("similar");
    expect(versusYardstick(0.42, 0.65)).toBe("lower");
    expect(versusYardstick(0.83, 0.7)).toBe("higher");
    expect(versusYardstick(0.5, null)).toBeNull();
  });
});

describe("Finding the yardstick row", () => {
  const row = (id: string, models: PlaygroundModels, status = "done", results: unknown = { stage: "screening" }) => ({ id, config: { models }, metrics: { status, results } });

  it("is the newest finished run with the current reader on every part", () => {
    expect(isYardstick(DEFAULT_MODELS)).toBe(true);
    expect(isYardstick(mixed)).toBe(false);
    expect(isYardstick({ ...DEFAULT_MODELS, h2h: STORED })).toBe(false);
    const rows = [row("running", DEFAULT_MODELS, "running", undefined), row("mixed", mixed), row("newest", DEFAULT_MODELS), row("older", DEFAULT_MODELS)];
    expect(findYardstick(rows)?.id).toBe("newest");
    expect(findYardstick([row("mixed", mixed)])).toBeNull();
  });
});

describe("Info popover placement", () => {
  const vp = { width: 390, height: 800 };
  const tip = { width: 288, height: 120 };
  it("opens below the button and stays inside the screen", () => {
    expect(placeTip({ top: 100, bottom: 124, left: 40 }, tip, vp)).toEqual({ top: 130, left: 40 });
    // Near the right edge: moved left so the whole popover shows.
    expect(placeTip({ top: 100, bottom: 124, left: 360 }, tip, vp).left).toBe(390 - 288 - 8);
    // Near the bottom: opens above.
    expect(placeTip({ top: 760, bottom: 784, left: 40 }, tip, vp).top).toBe(760 - 6 - 120);
  });
});
