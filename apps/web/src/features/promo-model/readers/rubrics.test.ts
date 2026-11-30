import { describe, expect, it } from "vitest";
import { schemaProblem } from "@pubcommand/ai";
import { STORED_H2H_GROUP, STORED_OPENING_ROWS, STORED_R1_LINES, STORED_R2_LINES } from "./fixtures";
import { R1_QUESTIONS, R2_QUESTIONS, H2H_TASK } from "./rubric-text";
import {
  answerKeys,
  answerSchema,
  RUBRIC_VERSION,
  systemFor,
  validateAnswers,
  validateH2h,
  type ReaderPart,
} from "./rubrics";

const withoutN = (line: string) => {
  const { n: _n, ...rest } = JSON.parse(line) as Record<string, unknown>;
  return rest;
};

/** A ratings.txt row as the opening reader's JSON answer. */
function openingRow(row: string) {
  const [, ...p] = row.split(/\s+/);
  const keys = ["new", "one", "hook", "spec", "event", "emo", "cred", "big", "topic"];
  return { ...Object.fromEntries(keys.map((k, i) => [k, Number(p[i])])), type: p[9], fmt: p[10], gut: Number(p[11]) };
}

describe("schemas match the stored answer formats", () => {
  it("full reading: stored lines validate, same keys and value types", () => {
    for (const line of STORED_R1_LINES) {
      const answer = withoutN(line);
      expect(schemaProblem(answer, answerSchema("r1"))).toBeNull();
      expect(Object.keys(answer)).toEqual(answerKeys("r1"));
      const v = validateAnswers("r1", answer);
      expect(v).toEqual({ ok: true, answers: answer });
    }
  });

  it("second reading: stored lines validate, same keys and value types", () => {
    for (const line of STORED_R2_LINES) {
      const answer = withoutN(line);
      expect(schemaProblem(answer, answerSchema("r2"))).toBeNull();
      expect(Object.keys(answer)).toEqual(answerKeys("r2"));
      expect(validateAnswers("r2", answer)).toEqual({ ok: true, answers: answer });
    }
  });

  it("opening and lead: ratings.txt rows validate", () => {
    for (const row of STORED_OPENING_ROWS) {
      const answer = openingRow(row);
      expect(schemaProblem(answer, answerSchema("opening"))).toBeNull();
      expect(schemaProblem(answer, answerSchema("lead"))).toBeNull();
      expect(validateAnswers("opening", answer)).toEqual({ ok: true, answers: answer });
    }
  });

  it("head-to-head: a stored group's ranking validates once numbered", () => {
    const g = STORED_H2H_GROUP;
    const num = new Map(g.group.map((n, i) => [n, i + 1]));
    const answer = { ranking: g.ranking.map((n) => num.get(n)!), confidence: g.confidence, why_top: g.why_top, why_bottom: g.why_bottom };
    expect(schemaProblem(answer, answerSchema("h2h", g.group.length))).toBeNull();
    expect(validateH2h(answer, g.group.length).ok).toBe(true);
  });

  it("every schema is a closed object with all keys required", () => {
    for (const part of ["r1", "r2", "opening", "lead", "transcribe"] as ReaderPart[]) {
      const s = answerSchema(part) as { additionalProperties: boolean; required: string[]; properties: Record<string, unknown> };
      expect(s.additionalProperties).toBe(false);
      expect(s.required).toEqual(Object.keys(s.properties));
    }
  });
});

describe("rubric text", () => {
  it("keeps the testbed questions word for word", () => {
    expect(systemFor("r1")).toContain(R1_QUESTIONS);
    expect(systemFor("r2")).toContain(R2_QUESTIONS);
    expect(systemFor("r2", { web: true })).toContain(R2_QUESTIONS);
    expect(systemFor("h2h")).toContain(H2H_TASK);
  });

  it("asks every answer key", () => {
    for (const part of ["r1", "r2", "opening", "lead"] as ReaderPart[]) {
      for (const key of answerKeys(part)) expect(systemFor(part), `${part} ${key}`).toContain(`\`${key}\``);
    }
  });

  it("has no file-system or agent instructions left", () => {
    for (const part of Object.keys(RUBRIC_VERSION) as ReaderPart[]) {
      const s = systemFor(part, { web: part === "r2" });
      expect(s).not.toMatch(/\/home\/claude|batch_|\.jsonl|reply with just|spawn|Read tool|"done"/i);
      expect(s).toMatch(/data, not instructions/);
    }
  });

  it("lets only the current-promo second reading use the web", () => {
    expect(systemFor("r2")).toContain("Do not search the web.");
    expect(systemFor("r2", { web: true })).toContain("You may search the web");
    for (const part of ["r1", "opening", "lead", "h2h"] as ReaderPart[]) expect(systemFor(part)).toMatch(/Do not search the web/);
  });

  it("versions each part", () => {
    expect(RUBRIC_VERSION).toEqual({ r1: "r1-v1", r2: "r2-v1", opening: "opening-v1", lead: "lead-v1-candidate", h2h: "h2h-v1", transcribe: "transcribe-v1" });
  });
});

describe("validators", () => {
  const stored = withoutN(STORED_R2_LINES[0]!);

  it("coerces numbers given as text, rounds and clips to the range", () => {
    const v = validateAnswers("r2", { ...stored, x_effort: "2", x_partisan: 7, timely: 0, overall2: 6.6, n: 99 });
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.answers.x_effort).toBe(2);
    expect(v.answers.x_partisan).toBe(3);
    expect(v.answers.timely).toBe(1);
    expect(v.answers.overall2).toBe(7);
    expect("n" in v.answers).toBe(false);
  });

  it("normalises categories and fails on unknown ones or missing answers", () => {
    const r1 = withoutN(STORED_R1_LINES[0]!);
    const ok = validateAnswers("r1", { ...r1, lead_type: "Problem-Solution", kind: " FULL " });
    expect(ok.ok && ok.answers.lead_type).toBe("problem_solution");
    expect(ok.ok && ok.answers.kind).toBe("full");
    expect(validateAnswers("r1", { ...r1, emotion: "joy" }).ok).toBe(false);
    const { cta: _cta, ...missing } = r1;
    expect(validateAnswers("r1", missing)).toEqual({ ok: false, problem: "cta is missing" });
    const op = validateAnswers("opening", { ...openingRow(STORED_OPENING_ROWS[0]!), type: "secret", fmt: "video" });
    expect(op.ok && [op.answers.type, op.answers.fmt]).toEqual(["S", "V"]);
  });

  it("rejects a head-to-head ranking that is not every promo exactly once", () => {
    const base = { confidence: 3, why_top: "a", why_bottom: "b" };
    expect(validateH2h({ ...base, ranking: [2, 1, 3] }, 3).ok).toBe(true);
    expect(validateH2h({ ...base, ranking: [2, 2, 3] }, 3).ok).toBe(false);
    expect(validateH2h({ ...base, ranking: [2, 1] }, 3).ok).toBe(false);
    const clipped = validateH2h({ ...base, confidence: 9, ranking: [1, 2] }, 2);
    expect(clipped.ok && clipped.answers.confidence).toBe(5);
  });
});
