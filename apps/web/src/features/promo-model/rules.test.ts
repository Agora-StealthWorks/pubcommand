import { describe, expect, it } from "vitest";
import { answerKeys } from "./readers/rubrics";
import { formatR, RULES, ruleById, ruleForAnswerKey, ruleStatusNow, type RuleHistoryPoint } from "./rules";

/** The timing re-read (RUBRIC3.md) is not a production reader yet; its keys are listed here. */
const RUBRIC3_KEYS = ["m_known", "m_theme", "m_news", "m_rising", "m_saturated", "m_catalyst", "m_market_fit", "m_need", "m_contrarian", "m_timely"];

describe("promo model rules", () => {
  it("has unique ids and only real reader answer keys", () => {
    expect(new Set(RULES.map((rule) => rule.id)).size).toBe(RULES.length);
    const known = new Set([...answerKeys("r1"), ...answerKeys("r2"), ...answerKeys("opening"), ...RUBRIC3_KEYS]);
    for (const rule of RULES) for (const key of rule.answerKeys) expect(known, `${rule.id}: ${key}`).toContain(key);
  });

  it("carries the testbed's held and not-held list (MODEL_SPEC §9)", () => {
    expect(ruleById("hook")).toMatchObject({ r: 0.33, n: 128, scope: "within_product", status: "held" });
    expect(ruleById("new-to-own")).toMatchObject({ r: 0.41, status: "held", scope: "across" });
    expect(ruleById("be-teach-yourself")).toMatchObject({ r: -0.42, scope: "back_end", status: "held" });
    expect(ruleById("money-pool-headline")).toMatchObject({ r: -0.2, status: "reversed" });
    expect(ruleById("disguised-asset")?.status).toBe("reversed");
    expect(ruleById("proof-score")?.status).toBe("not_held");
    expect(ruleById("market-direction")).toMatchObject({ status: "not_held", answerKeys: [] });
    expect(RULES.filter((rule) => rule.status === "held")).toHaveLength(17);
  });

  it("tags a copy factor by its answer key, with or without the part", () => {
    expect(ruleForAnswerKey("l_hook")?.id).toBe("hook");
    expect(ruleForAnswerKey("hook")?.id).toBe("hook");
    expect(ruleForAnswerKey("opening.hook")?.id).toBe("hook");
    expect(ruleForAnswerKey("r2:x_power_access")?.id).toBe("power-access");
    expect(ruleForAnswerKey("t_rising")?.id).toBe("rising-topic");
    expect(ruleForAnswerKey("x_scale_headline")?.status).toBe("reversed");
    expect(ruleForAnswerKey("l_emotion")).toBeNull();
    expect(ruleForAnswerKey("nonsense")).toBeNull();
  });

  it("formats r for people", () => {
    expect(formatR(0.33)).toBe("+0.33");
    expect(formatR(-0.42)).toBe("−0.42");
    expect(formatR(null)).toBe("~0");
  });

  it("retires a held rule only after two quarters near zero on enough promos", () => {
    const hook = ruleById("hook")!;
    const months = (r: number, n = 40): RuleHistoryPoint[] => ["2027-01", "2027-02", "2027-03", "2027-04", "2027-05", "2027-06"].map((month) => ({ month, r, n }));
    expect(ruleStatusNow(hook, months(0.01))).toBe("retired");
    expect(ruleStatusNow(hook, months(0.01).slice(1))).toBe("held");
    expect(ruleStatusNow(hook, months(0.01, 20))).toBe("held");
    expect(ruleStatusNow(hook, [...months(0.01).slice(0, 5), { month: "2027-06", r: 0.2, n: 40 }])).toBe("held");
    expect(ruleStatusNow(ruleById("proof-score")!, months(0.01))).toBe("not_held");
  });

});
