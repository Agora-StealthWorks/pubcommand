import { EMAIL_TYPE_LABELS, EMAIL_TYPES, type IspyEmailType } from "./types";

/**
 * How iSpy learns from staff type fixes. Every fix is kept as a correction
 * (what iSpy said, what it really is, the sender, the subject, an excerpt and an
 * optional "why"). They are used two ways, both cheap:
 *  1. Examples: the one AI call for a new copy is shown recent fixes from the same
 *     feed (the sender's own first), so it learns the distinction.
 *  2. Habits: when staff have fixed the same sender (or list) from type A to type B
 *     at least twice, and never the other way, a new copy that comes out as A is B.
 */
export type TypeCorrection = {
  fromAddress: string;
  listId: string | null;
  subject: string;
  excerpt: string;
  wasType: string;
  correctType: string;
  note: string | null;
  createdAt: Date;
};

export const HABIT_MIN_FIXES = 2;
export const MAX_PROMPT_CORRECTIONS = 12;

const isType = (t: string): t is IspyEmailType => (EMAIL_TYPES as readonly string[]).includes(t);
export const typeLabel = (t: string): string => (isType(t) ? EMAIL_TYPE_LABELS[t] : t);

/** The AI's hint vocabulary for a stored type (lifts are split later by who owns the page). */
export function typeToHint(type: string): "editorial" | "promo" | "lift" | "welcome" | "other" {
  if (type === "EDITORIAL") return "editorial";
  if (type === "PROMO") return "promo";
  if (type === "INTERNAL_LIFT" || type === "EXTERNAL_LIFT") return "lift";
  if (type === "WELCOME") return "welcome";
  return "other";
}

const domainOf = (address: string): string => address.toLowerCase().split("@")[1] ?? "";

/**
 * A learned habit for this sender or list: the type staff keep changing `decided` into.
 * The sender's own fixes count first, then the list's. Any fix of `decided` into a
 * different type (or back) cancels the habit, so a mixed record never auto-applies.
 */
export function habitType(corrections: readonly TypeCorrection[], email: { fromAddress: string; listId: string | null }, decided: string): string | null {
  const from = email.fromAddress.toLowerCase();
  const scopes = [corrections.filter((c) => c.fromAddress.toLowerCase() === from), email.listId ? corrections.filter((c) => c.listId === email.listId) : []];
  for (const scope of scopes) {
    const fromDecided = scope.filter((c) => c.wasType === decided && c.correctType !== decided);
    if (fromDecided.length < HABIT_MIN_FIXES) continue;
    const targets = new Set(fromDecided.map((c) => c.correctType));
    if (targets.size !== 1) continue;
    const target = [...targets][0]!;
    // Staff also fixed this sender from the target back to `decided`: no habit.
    if (scope.some((c) => c.wasType === target && c.correctType === decided)) continue;
    return target;
  }
  return null;
}

/** Pick the corrections to show the AI: this sender's, then its domain's, then the newest. */
export function pickPromptCorrections(corrections: readonly TypeCorrection[], fromAddress: string, max = MAX_PROMPT_CORRECTIONS): TypeCorrection[] {
  const from = fromAddress.toLowerCase();
  const domain = domainOf(from);
  const rank = (c: TypeCorrection) => (c.fromAddress.toLowerCase() === from ? 0 : domain && domainOf(c.fromAddress) === domain ? 1 : 2);
  return [...corrections].sort((a, b) => rank(a) - rank(b) || b.createdAt.getTime() - a.createdAt.getTime()).slice(0, max);
}

const oneLine = (s: string, max: number) => s.replace(/\s+/g, " ").trim().slice(0, max);

/** The block added to the extraction system prompt. Empty when there are no fixes yet. */
export function correctionsPromptBlock(corrections: readonly TypeCorrection[]): string {
  if (!corrections.length) return "";
  const lines = corrections.map((c) => {
    const why = c.note ? ` Why: ${oneLine(c.note, 200)}` : "";
    return `- From ${c.fromAddress}, subject "${oneLine(c.subject, 120)}": looked like ${typeToHint(c.wasType)}, staff say ${typeToHint(c.correctType)}.${why} Starts: "${oneLine(c.excerpt, 220)}"`;
  });
  return [
    "",
    "Staff corrected these earlier typeHint decisions. Learn the distinction they draw and apply it to similar emails (same sender, same kind of wording):",
    ...lines,
  ].join("\n");
}

/** The Master Brain note: the habits iSpy now follows and the latest fixes. */
export function correctionsNote(feedLabel: string, corrections: readonly TypeCorrection[], habits: readonly { scope: string; from: string; to: string; fixes: number }[]): { title: string; body: string } {
  const rows = corrections.slice(0, 60).map((c) => `| ${c.createdAt.toISOString().slice(0, 10)} | ${c.fromAddress} | ${oneLine(c.subject, 80).replace(/\|/g, "/")} | ${typeLabel(c.wasType)} | ${typeLabel(c.correctType)} | ${c.note ? oneLine(c.note, 120).replace(/\|/g, "/") : ""} |`);
  return {
    title: `iSpy: how staff correct email types (${feedLabel})`,
    body: [
      `# iSpy: how staff correct email types (${feedLabel})`,
      "",
      "Staff fix an email's type in the console. iSpy shows the newest fixes to the AI that reads each new email, and applies a habit when staff have changed the same sender or list from one type to another at least twice.",
      "",
      "## Habits iSpy applies",
      habits.length ? habits.map((h) => `- ${h.scope}: ${typeLabel(h.from)} → **${typeLabel(h.to)}** (${h.fixes} fixes)`).join("\n") : "- None yet.",
      "",
      "## Latest fixes",
      "| date | sender | subject | iSpy said | really | why |",
      "| --- | --- | --- | --- | --- | --- |",
      ...rows,
    ].join("\n"),
  };
}

/** Every habit in a set of corrections, by sender and by list (for the note and the console). */
export function allHabits(corrections: readonly TypeCorrection[], listNames: ReadonlyMap<string, string> = new Map()): { scope: string; from: string; to: string; fixes: number }[] {
  const out: { scope: string; from: string; to: string; fixes: number }[] = [];
  const seen = new Set<string>();
  for (const c of corrections) {
    for (const [scope, probe] of [
      [`sender ${c.fromAddress.toLowerCase()}`, { fromAddress: c.fromAddress, listId: null }],
      ...(c.listId ? [[`list ${listNames.get(c.listId) ?? c.listId}`, { fromAddress: "\u0000", listId: c.listId }] as const] : []),
    ] as const) {
      const key = `${scope}:${c.wasType}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const to = habitType(corrections, probe, c.wasType);
      if (to) {
        const fixes = corrections.filter((x) => x.wasType === c.wasType && x.correctType === to && (probe.listId ? x.listId === probe.listId : x.fromAddress.toLowerCase() === probe.fromAddress.toLowerCase())).length;
        out.push({ scope, from: c.wasType, to, fixes });
      }
    }
  }
  return out;
}
