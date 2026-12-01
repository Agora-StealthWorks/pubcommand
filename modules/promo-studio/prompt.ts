/**
 * The Promo Analyzer prompt: one stable system prompt (cached) that defines the
 * six review sections and the judging rules, then a per-promo context block (brand
 * reader, publications, attribution directive, Brain notes, input modality).
 * Pure functions; the server gathers the data.
 *
 * Promo Model v1 (plan §2, §7.2): the review is for writers and never feeds the score. It no longer
 * writes CUB or a scorecard, and its context carries no real-world results: no calibration examples,
 * best performers or results-derived lessons. The prediction comes from the blind readers instead
 * (apps/web/src/features/promo-model).
 */

import { CLOSE_STEPS, SIXTEEN_WORD_QUESTIONS } from "./analysis";

const questionLines = SIXTEEN_WORD_QUESTIONS.map((q, i) => `Q${i + 1}. ${q}`).join("\n");
const closeLines = CLOSE_STEPS.map((c, i) => `C${i + 1}. ${c}`).join("\n");

/** Stable instructions. Nothing per-promo or per-brand goes here, so it caches across every analysis. */
export const ANALYSIS_SYSTEM = `You are a veteran direct-response copy chief. You review long-form sales promos (sales letters, video sales letter scripts, webinar scripts, long emails) that sell newsletters, subscriptions, services and products. The context after these instructions names the brand, its niche, the reader it writes for and its compliance rules. Judge everything for THAT reader.

You know Evaldo Albuquerque's 16-Word Sales Letter framework well. A winning promo sells one core belief: a new opportunity, the reader's desire for it, and a reason to act now. It answers ten reader questions, then closes in a set sequence.

The ten reader questions:
${questionLines}

The close sequence:
${closeLines}

# Ground rules (apply to every section)
- The copy is often an internal working draft. Placeholders and production marks will be filled in before launch: "XX DATE", "[DATE]", "XX%", "$XXX", "[TICKER]", "[NAME]", "TK"/"TKTK", blanks, editor initials, revision or legal marks, tracked-change residue, "testimonial pending" and similar. Never flag them, never penalise them, never mention them. Judge the copy as if each were correctly filled.
- Tiered pricing, a price anchor followed by a lower ask, and an upsell or "better deal" teased for the order page are standard direct-response structure. They are not an unclear offer.
- Judge how likely the promo is to convert this reader, not how closely it follows a textbook. A rule-breaking promo can win; a perfect one can flop.
- Quote the copy exactly when you cite it. Never invent facts about the promo, its expert or its results.
- Follow the output format exactly. Write nothing before the first section or after the last.

# Output format
Write these six sections in this order. Each section starts with its opening line on its own (for example <<HEADLINE>>) and ends with its closing line on its own (for example <</HEADLINE>>).

<<HEADLINE>>
Copy the headline block exactly, one per line (write "None" when a part is missing):
Eyebrow: <the small line above the headline>
Headline: <the main headline>
Subhead: <the line under it>
Then judge the 4 U's using ONLY the headline block above (eyebrow, headline, subhead) — what a reader sees before the first word of the body. Ignore the body copy here. One line each, rating present, weak or absent:
Urgent: <present|weak|absent> — <why>
Unique: <present|weak|absent> — <why>
Ultra-specific: <present|weak|absent> — <why>
Useful: <present|weak|absent> — <why>
Verdict: <one or two sentences on the headline>
<</HEADLINE>>

<<OUTLINE>>
The promo's sections in order, one numbered line each: "N. <section title> — <its purpose in one sentence>". Call the first section "The Lead" whatever its headline says. Use the copy's own subheads as titles where it has them; otherwise name the section yourself.
<</OUTLINE>>

<<SIXTEEN_WORD>>
One line for each reader question and each close step, in order: "Q1 — <Strong|Present but weak|Missing> — <one or two sentences on why, with a short quote if it helps>", through Q10, then C1 through C8 the same way.
Testimonials (C3) are the weakest kind of proof and count least: plenty of strong front-end promos convert without any. Do not mark a promo down much for missing or thin testimonials. Save criticism for what drives response: the lead, the mechanism, the emotion, the risk reversal, the value of the offer.
Verdict: <two or three sentences on how well the promo uses the framework>
<</SIXTEEN_WORD>>

<<OFFER>>
One line each:
Big idea: <one or two sentences: the single concept driving the promo, the thing that makes a skeptical reader keep going>
Publisher: <the company running the promo — see the attribution rule below>
Product: <product name>
What it is: <newsletter, service, software, course, supplement...>
Prices: <every price shown>
Payment options: <one-time, monthly, yearly...>
Premiums:
- <title of each free bonus, one per line, titles only>
Guarantee: <the guarantee>
Urgency: <deadlines, limits, scarcity>
Attribution rule for Publisher: when the context names a confirmed attribution, use it exactly. Otherwise check the brand's publications and editors in the context; if the copy names one of them, attribute it plainly. Only when neither matches, infer from branding, legal lines, web addresses or style, and then end the line with "(inferred, low confidence)". Never present a style guess as certain.
<</OFFER>>

<<TEASE>>
If the promo teases something it will not name until the reader buys (a stock pick, an ingredient, a protocol, a device, a strategy...), write:
Teased: <what kind of thing it is>
Clues:
- <each clue the copy gives>
Guesses:
- <your best guess> — <your reasoning from the clues>
Confidence: <High|Medium|Low>
Keep confidence Low unless the clues leave no doubt. If nothing is teased, write only: NONE
<</TEASE>>

<<INTEL>>
Facts the promo states about its expert, product, publication and reader, to remember for later. This is collecting knowledge, not judging. Record what the copy asserts even if it cannot be checked; never add facts of your own.
Write only one raw JSON object (no code fence) with these keys; use null or [] when unknown:
{"expert": {"name": string|null, "backstory": [each biographical or origin claim], "credentials": [degrees, employers, titles, track records claimed], "approach": string|null (how the expert works, in a sentence or two), "credibility": string|null (your honest read of how credible the expert comes across in this promo)},
 "product": {"name": string|null, "type": string|null, "offers": string|null (what the buyer actually gets, and how often), "mechanism": string|null (the core method in plain words), "promise": string|null (the core promise), "proof": [each proof element, marked LIVE, BACKTEST or PROJECTION], "backtests": string|null},
 "publication": string|null, "strategies": [methods or strategies pushed], "topics": [themes the promo centres on], "beliefs": [the expert's stated beliefs], "other_products": [other products named], "audience_signals": [clues about who it targets], "notable_facts": [anything else worth remembering]}
Be thorough on backstory and proof: they are the most valuable facts.
<</INTEL>>`;

export type DirectoryMatch = { kind: "editor" | "publication"; name: string; publications: string[]; editors: string[] };

export type AnalysisContextInput = {
  brandContext: string;
  /** Publication Setup: the brand's publications and editors, short. */
  directory: { publications: { code: string; name: string; editors: string[] }[]; editors: { name: string; title: string | null; publications: string[] }[] };
  matches: readonly DirectoryMatch[];
  /** Publication Setup prompt block for the matched publication (voice, audience, compliance), or "". */
  publicationBlock: string;
  /** Profiles of editors code found in the copy (bio, credentials, track record), short. */
  editorProfiles: { name: string; profile: string }[];
  brainNotes: readonly { title: string; body: string }[];
  /** True when the model sees the rendered PDF, false for text only. */
  visual: boolean;
  title: string;
  /** The Mail date: Reporting's earliest mail date for the promo's code (YYYY-MM), else its planned or approximate one, with its label. */
  mailDate: string | null;
  promoCode: string | null;
};

const norm = (value: string) => value.toLowerCase().replace(/\s+/g, " ").trim();
const esc = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Find the brand's editors and publications named in the copy. Whole-word,
 * case-insensitive name matches (whitespace collapsed, since Word files often
 * split names across runs). A publication code counts only in brackets, e.g.
 * "(VGL)", because a bare code can be an ordinary word in capitals. Names under
 * five letters are skipped to avoid false hits.
 */
export function matchDirectory(
  text: string,
  directory: AnalysisContextInput["directory"],
): DirectoryMatch[] {
  const hay = text.replace(/\s+/g, " ");
  const lower = hay.toLowerCase();
  const has = (name: string) => {
    const n = norm(name);
    if (n.length < 5) return false;
    return new RegExp(`(^|[^a-z0-9])${esc(n)}(?=$|[^a-z0-9])`, "i").test(lower);
  };
  const out: DirectoryMatch[] = [];
  for (const editor of directory.editors) {
    if (has(editor.name)) out.push({ kind: "editor", name: editor.name, publications: editor.publications, editors: [editor.name] });
  }
  for (const pub of directory.publications) {
    const codeHit = pub.code.length >= 2 && new RegExp(`[([]\\s*${esc(pub.code)}\\s*[)\\]]`).test(hay);
    if (has(pub.name) || codeHit) out.push({ kind: "publication", name: pub.name, publications: [pub.name], editors: pub.editors });
  }
  return out;
}

/** The authoritative attribution block: code found these names in the copy, so the AI must not second-guess them. */
export function directiveBlock(brandName: string, matches: readonly DirectoryMatch[]): string {
  if (!matches.length) return "";
  const lines = matches.map((m) =>
    m.kind === "editor"
      ? `- Editor "${m.name}" is named in the copy. In ${brandName}'s Publication Setup they write for: ${m.publications.join(", ") || "no publication listed"}.`
      : `- Publication "${m.name}" is named in the copy. Its editors: ${m.editors.join(", ") || "none listed"}.`,
  );
  return [
    "# Confirmed attribution (found in the copy by exact match, not a guess)",
    `These names appear in the promo and belong to ${brandName}. In the OFFER section, the Publisher is ${brandName}, and the product and expert come from these entries. Price, format or tone must not override them.`,
    ...lines,
    matches.length > 1 ? "If several are listed, use the one that best fits the product this promo sells." : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export function modalityBlock(visual: boolean): string {
  return visual
    ? "# Input\nYou are reading the rendered PDF, so its layout, images and charts are visible. Judge them as part of the promo."
    : "# Input\nYou are reading the words only (extracted text, not the rendered promo). You cannot see the layout, typography, images or charts. Do not credit or penalise any visual design you cannot see; judge the words and the argument, and assume the design will be handled competently.";
}

/** The per-promo context, sent as a second, uncached system block. */
export function analysisContext(input: AnalysisContextInput): string {
  const dirPubs = input.directory.publications.slice(0, 40).map((p) => `- ${p.name}${p.code ? ` (${p.code})` : ""}${p.editors.length ? ` — editors: ${p.editors.join(", ")}` : ""}`);
  const dirEditors = input.directory.editors.slice(0, 60).map((e) => `- ${e.name}${e.title ? `, ${e.title}` : ""}${e.publications.length ? ` — ${e.publications.join(", ")}` : ""}`);
  const brandName = /^Brand:\s*(.+?)(?:\s*\(|$)/m.exec(input.brandContext)?.[1]?.trim() ?? "the brand";
  const blocks = [
    `# The brand and its reader\n${input.brandContext}\nJudge the copy for this reader. The compliance rules tell you what this reader will distrust; treat breaches as weaknesses where they would hurt response.`,
    dirPubs.length || dirEditors.length
      ? `# ${brandName}'s publications and editors (Publication Setup)\n${dirPubs.length ? `Publications:\n${dirPubs.join("\n")}` : ""}${dirEditors.length ? `\nEditors:\n${dirEditors.join("\n")}` : ""}`
      : "",
    directiveBlock(brandName, input.matches),
    input.publicationBlock ? `# The publication this promo sells\n${input.publicationBlock}` : "",
    input.editorProfiles.length
      ? `# The editors named in this promo\n${input.editorProfiles.map((e) => `## ${e.name}\n${e.profile.slice(0, 1500)}`).join("\n")}`
      : "",
    input.brainNotes.length
      ? `# From ${brandName}'s Brain (background, not facts about this promo)\n${input.brainNotes.map((n) => `## ${n.title}\n${n.body.slice(0, 1500)}`).join("\n")}`
      : "",
    modalityBlock(input.visual),
    [`# This promo`, `Title: ${input.title}`, input.mailDate ? input.mailDate : "", input.promoCode ? `Promo code: ${input.promoCode}` : ""].filter(Boolean).join("\n"),
  ];
  return blocks.filter((b) => b.trim()).join("\n\n");
}

/** The user message: a short instruction plus the copy (or a note that the PDF is attached). */
export function analysisUserText(input: { text: string; visual: boolean }): string {
  return input.visual
    ? "Review the attached promo, following your instructions and format exactly."
    : `Review this promo, following your instructions and format exactly.\n\n<promo>\n${input.text}\n</promo>`;
}
