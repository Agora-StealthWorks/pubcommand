/**
 * The 74 counted book traits (Promo Model v1, part 4d): an exact port of `lessons()` in
 * tools/promo-model/traits.py (testbed lessons.py). No AI: sentence and paragraph length, "you"
 * rate, subheads, fear and gain words, named sources, guarantee length, influence-principle word
 * lists, the ten reader questions and their order. Keep in step with the Python; the parity test
 * (traits.test.ts) checks it on Python's own output.
 *
 * All 74 are always counted. Which ones a model version reads is its artifact's part d `features`: v1 reads all 74,
 * v1.2 reads 58 (it was fitted without the 16 formatting traits in its `droppedTraits`). Nothing here filters them.
 */
import { count, cpLen, cpSlice, py, pySplit, PY_SPACE } from "./pyregex";

export type Bucket = "fe" | "be";
export type Traits = Record<string, number>;

const MONTH = "(?:January|February|March|April|May|June|July|August|September|October|November|December)";
const I = { ignoreCase: true };
const C0 = {};

const EV: [string, string][] = [
  ["q1_different", String.raw`\b(?:unlike|different from|nothing like|never (?:before )?seen|has nothing to do with|forget (?:everything|what))\b`],
  ["q2_for_me", String.raw`\byou(?:'ll| will| could| can| might)\b[^.]{0,60}(?:\$|\bprofit|\bgain|\bincome|\bretire|\bwealth|\brich)`],
  ["q3_real", String.raw`\b(?:according to|reported|confirmed|study|data shows?|on record|documented|proof|proven|evidence)\b`],
  ["q4_holding_back", String.raw`\b(?:the real (?:reason|problem)|not your fault|what(?:'s| is) (?:really )?holding|the truth is|here's the problem|most (?:people|investors) (?:never|don't|miss))\b`],
  ["q5_blame", String.raw`\b(?:Wall Street|elites?|insiders|bureaucrats|politicians|big banks?|the (?:media|establishment|government|Fed)|they don't want you|rigged|greedy)\b`],
  ["q6_why_now", String.raw`\b(?:right now|before it's too late|window (?:is|will)|days? (?:from now|away|left)|as soon as|any day now|time is running|deadline|by ` + MONTH + String.raw`)\b`],
  ["q7_trust", String.raw`\b(?:Ph\.?D|former|founder|years? of experience|I(?:'ve| have) (?:spent|been)|track record|my (?:readers|subscribers)|as seen (?:on|in)|featured (?:on|in)|bestselling|hedge fund|advis[eo]r to)\b`],
  ["q8_how_works", String.raw`\b(?:here's how|how it works|works like this|it's simple|step (?:one|two|1|2)|the way it works|let me explain|here's what happens)\b`],
  ["q9_get_started", String.raw`\b(?:to get started|get started|click (?:the|below|here)|join (?:us|me|now|today)|order form|subscribe|sign up|claim your)\b`],
  ["q10_lose", String.raw`\b(?:nothing to lose|risk[- ]free|no risk|money[- ]back|full refund|every penny|no questions asked|guarantee)\b`],
];

// Compiled once. `[pattern, ignoreCase]`: Python's cnt() defaults to re.I; `C0` is flags=0.
const R = (p: string, o: { ignoreCase?: boolean } = I) => py(p, o);
const RX = {
  nums: R(String.raw`(?<![\w.])\d[\d,]*(?:\.\d+)?`),
  sentSplit: new RegExp(`(?<=[.!?])[${PY_SPACE}]+`, "u"),
  paraSplit: new RegExp(`\\n[${PY_SPACE}]*\\n`, "u"),
  nonWord: R(String.raw`\W`),
  endsRound: py(String.raw`(?:0|5)$`, { global: false }),
  you: R(String.raw`\byou(?:r|rs|'ll|'re|'ve|'d)?\b`),
  i: R(String.raw`\b(?:I|I'm|I've|I'll|my|me)\b`, C0),
  contractions: R(String.raw`\b\w+'(?:s|t|re|ve|ll|d|m)\b`),
  storyLead: R(String.raw`\b(?:I was|I remember|years ago|one (?:day|morning|night)|it was (?:a|the)|back in \d{4}|when I (?:was|first))\b`),
  subheads: R(String.raw`(?m)^#{1,4}\s|^\*\*[^*\n]{8,90}\*\*\s*$|^[A-Z][^.!?\n]{15,80}$`, C0),
  ellipses: R(String.raw`\.\.\.|…`),
  parens: R(String.raw`\([^)]{3,120}\)`),
  bullets: R(String.raw`(?m)^\s*(?:[-*•✓●]|\d{1,2}[.)])\s+\S`),
  transitions: R(String.raw`(?:^|[.!?]\s+)(?:And|But|So|Now|Look|Listen|You see|Here's why|Here's the thing|In fact|What's more|Think about it|That's why|Because|Yet|Still|Plus|Bottom line|The truth is|Let me explain|Fact is)\b`, C0),
  allcaps: R(String.raw`\b[A-Z]{4,}\b`, C0),
  fear: R(String.raw`\b(?:crash|collaps\w+|crisis|danger\w*|threat\w*|wipe[d]? out|los[es]\w*|bankrupt\w*|catastroph\w+|devastat\w+|panic|fear\w*|worr\w+|disaster|destroy\w*|risk\w*|warning|nightmare)\b`),
  greed: R(String.raw`\b(?:rich\w*|wealth\w*|millionaire|fortune|gains?|profits?|windfall|income|payout|cash|retire\w*|double|triple|\d+x|10-bagger|life-changing)\b`),
  leadFear: R(String.raw`\b(?:crash|collaps\w+|crisis|danger\w*|threat\w*|wipe|los[es]\w*|bankrupt\w*|catastroph\w+|warning|disaster)\b`),
  leadGreed: R(String.raw`\b(?:rich\w*|wealth\w*|millionaire|fortune|gains?|profits?|windfall|income|retire\w*)\b`),
  sources: R(String.raw`\b(?:Wall Street Journal|Forbes|Bloomberg|Reuters|CNBC|Fox|Barron's|Financial Times|New York Times|Washington Post|Goldman|Morgan Stanley|JPMorgan|BlackRock|Harvard|MIT|Stanford|McKinsey|Fortune|The Economist|Associated Press|NPR|CNN)\b`, C0),
  testimonials: R(String.raw`"[^"]{30,300}"\s*[-–—]\s*[A-Z][a-z]+`, C0),
  guarantee: R(String.raw`\bguarant\w+`),
  guaranteeStrong: R(String.raw`\b(?:every penny|no questions asked|100%|full refund|iron-?clad|unconditional|double your money)\b`),
  guarDays: R(String.raw`\b(\d{2,3})[- ]day`, C0), // re.findall without flags: case-sensitive
  premiums: R(String.raw`\b(?:bonus|free (?:report|gift|copy|guide)|special report|FREE)\b`, C0),
  fascinations: R(String.raw`(?m)^\s*(?:[-*•✓●]\s*)?(?:How to|Why|What|The (?:one|secret|single|\d+)|When to|Where to|\d+ (?:ways|reasons|stocks|steps))\b`, C0),
  dimensionalize: R(String.raw`\b(?:that means|which means|imagine|picture this|in other words|think about what|put another way|to put that in perspective)\b`),
  usp: R(String.raw`\b(?:the only|the first|no one else|nobody else|one of a kind|unlike any)\b`),
  power: R(String.raw`\b(?:amazing|secret\w*|discover\w*|proven|shocking|instantly|breakthrough|weird|bizarre|strange|stunning|urgent|exposed|revealed|banned|forbidden|little-known|hidden|insider)\b`),
  leadPower: R(String.raw`\b(?:amazing|secret\w*|discover\w*|proven|shocking|breakthrough|weird|bizarre|strange|stunning|urgent|exposed|revealed|banned|forbidden|little-known|hidden|insider)\b`),
  commands: R(String.raw`(?:^|[.!?]\s+)(?:Click|Call|Join|Order|Act|Go|Take|Claim|Get|Grab|Start|Simply|Just)\b`, C0),
  whatToDo: R(String.raw`\b(?:here's what (?:to do|I want you to do|you (?:need|should) do)|all you (?:have to|need to) do|your next step)\b`),
  whoIAm: py(String.raw`\b(?:my name is|I'm [A-Z][a-z]+ [A-Z][a-z]+|I am [A-Z][a-z]+ [A-Z][a-z]+)\b`, { global: false }),
  reciprocity: R(String.raw`\b(?:free|gift|complimentary|on me|my treat|at no (?:cost|charge)|yours to keep|I'(?:d|ll) like to (?:give|send))\b`),
  commitment: R(String.raw`\b(?:if you (?:agree|believe|care|want)|you (?:already|probably) (?:know|agree)|like I said|as you (?:know|saw)|remember when|you owe it to yourself)\b`),
  socialProof: R(String.raw`\b\d[\d,]*\+?\s+(?:readers|subscribers|members|people|investors|Americans|folks|traders)\b|\b(?:thousands|millions|hundreds) of (?:readers|subscribers|members|people|investors|Americans|folks)\b|\bjoin(?:ed|ing)?\b`),
  authority: R(String.raw`\b(?:Dr\.|Ph\.?D|professor|former|CIA|Pentagon|White House|Federal Reserve|Nobel|Goldman|hedge fund|billionaire|expert|economist|analyst|advis[eo]r)\b`),
  liking: R(String.raw`\b(?:like you|folks like|people like (?:us|you)|regular (?:Americans|folks|people)|everyday|hardworking|ordinary (?:Americans|folks|people)|my (?:wife|dad|father|mother|family|kids))\b`),
  scarcity: R(String.raw`\b(?:limited|only \d+|spots?|closes?|closing|deadline|last chance|never again|expires?|midnight|while (?:it|they) last|won't last|running out)\b`),
  closeScarcity: R(String.raw`\b(?:limited|only \d+|spots?|closes?|closing|deadline|last chance|never again|expires?|midnight|won't last|running out)\b`),
  unity: R(String.raw`\b(?:we|us|our|fellow|patriots?|Americans|together|folks)\b`),
  because: R(String.raw`\bbecause\b`),
  openYou: R(String.raw`\byou(?:r|'ll|'re)?\b`),
  openMystery: R(String.raw`\b(?:why|how|what if|secret|hidden|strange|mystery|nobody|no one)\b`),
  digit: R(String.raw`\d`),
  openThreat: R(String.raw`\b(?:crash|crisis|warning|danger|threat|collapse|lose|urgent)\w*`),
  newOpportunity: R(String.raw`\b(?:new|first[- ]ever|never before|brand[- ]new|breakthrough|discovery|just (?:announced|released|signed|approved)|for the first time)\b`),
  oneThing: R(String.raw`\b(?:one (?:thing|company|stock|move|trade|ticker|investment)|single (?:company|stock|move|trade))\b`),
  ev: EV.map(([name, p]) => [name, R(p), py(p, { ignoreCase: true, global: false })] as const),
};
const BLAME = RX.ev[4]![1];

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const share = (xs: number[], test: (x: number) => boolean) => xs.filter(test).length / xs.length;
function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}
function ranks(xs: number[]): number[] {
  const order = xs.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
  const r = new Array<number>(xs.length);
  for (let i = 0; i < order.length; ) {
    let j = i;
    while (j + 1 < order.length && order[j + 1]![0] === order[i]![0]) j++;
    for (let k = i; k <= j; k++) r[order[k]![1]] = (i + j) / 2 + 1;
    i = j + 1;
  }
  return r;
}
/** scipy.stats.spearmanr(a, b)[0]; NaN when either side is constant. */
function spearman(a: number[], b: number[]): number {
  const ra = ranks(a);
  const rb = ranks(b);
  const ma = mean(ra);
  const mb = mean(rb);
  let sab = 0;
  let saa = 0;
  let sbb = 0;
  for (let i = 0; i < ra.length; i++) {
    sab += (ra[i]! - ma) * (rb[i]! - mb);
    saa += (ra[i]! - ma) ** 2;
    sbb += (rb[i]! - mb) ** 2;
  }
  return saa === 0 || sbb === 0 ? NaN : sab / Math.sqrt(saa * sbb);
}
function firstPos(re: RegExp, t: string, tLen: number): number {
  const m = re.exec(t);
  return m ? cpLen(t.slice(0, m.index)) / Math.max(tLen, 1) : NaN;
}

/**
 * Python `lessons({text, bucket})`, raw: values can be NaN exactly where Python's are
 * (E_in_order when the question positions tie completely). Use `bookTraits()` for model input.
 */
export function lessons(text: string, bucket: Bucket): Traits {
  const t = cpSlice(text, 150000);
  const words = pySplit(t);
  const w = Math.max(words.length, 1);
  const k = 1000 / w;
  const L = words.slice(0, 700).join(" ");
  const O = words.slice(0, 150).join(" ");
  const C = words.slice(-1200).join(" ");
  const sents = t.split(RX.sentSplit).filter((s) => pySplit(s).length > 0);
  const paras = t.split(RX.paraSplit).filter((p) => pySplit(p).length > 0);
  const sl = sents.length ? sents.map((s) => pySplit(s).length) : [1];
  const pl = paras.length ? paras.map((p) => pySplit(p).length) : [1];
  const nums = [...t.matchAll(RX.nums)].map((m) => m[0]);
  const f: Traits = {};
  // Gary Halbert
  f.H_you_rate = count(RX.you, t) * k;
  f.H_i_rate = count(RX.i, t) * k;
  f.H_you_to_i = f.H_you_rate / (f.H_i_rate + 1);
  f.H_contractions = count(RX.contractions, t) * k;
  f.H_sent_len = mean(sl);
  f.H_short_sent_share = share(sl, (x) => x <= 8);
  f.H_long_sent_share = share(sl, (x) => x >= 30);
  f.H_para_len = median(pl);
  f.H_one_line_paras = share(pl, (x) => x <= 12);
  f.H_word_len = words.length ? mean(words.map(cpLen)) : NaN;
  f.H_long_words = words.length ? share(words.map((x) => cpLen(x.replace(RX.nonWord, ""))), (n) => n >= 9) : NaN;
  f.H_precise_numbers = nums.length
    ? share(nums.map((n) => (!RX.endsRound.test(n.replaceAll(",", "").split(".")[0]!) || n.includes(".") ? 1 : 0)), (x) => x === 1)
    : 0;
  f.H_numbers = nums.length * k;
  f.H_story_lead = count(RX.storyLead, L);
  // Bond Halbert
  f.B_subheads = count(RX.subheads, t) * k;
  f.B_ellipses = count(RX.ellipses, t) * k;
  f.B_parens = count(RX.parens, t) * k;
  f.B_commas_per_sent = t.split(",").length - 1;
  f.B_commas_per_sent /= Math.max(sents.length, 1);
  f.B_bullets = count(RX.bullets, t) * k;
  f.B_transitions = count(RX.transitions, t) * k;
  f.B_questions = (t.split("?").length - 1) * k;
  f.B_exclaims = (t.split("!").length - 1) * k;
  f.B_allcaps = count(RX.allcaps, t) * k;
  // Makepeace
  const fear = count(RX.fear, t) * k;
  const greed = count(RX.greed, t) * k;
  f.M_fear = fear;
  f.M_greed = greed;
  f.M_emotion_total = fear + greed;
  f.M_fear_share = fear / (fear + greed + 1e-6);
  f.M_lead_fear = count(RX.leadFear, L);
  f.M_lead_greed = count(RX.leadGreed, L);
  f.M_named_sources = count(RX.sources, t) * k;
  f.M_proof_words = count(RX.ev[2]![1], t) * k;
  f.M_credentials = count(RX.ev[6]![1], t) * k;
  f.M_testimonials = count(RX.testimonials, t) * k;
  f.M_guarantee_words = count(RX.guarantee, t) * k;
  f.M_guarantee_strong = count(RX.guaranteeStrong, C);
  f.M_guar_days = Math.min(Math.max(0, ...[...C.matchAll(RX.guarDays)].map((m) => Number(m[1]))), 365);
  f.M_premiums = count(RX.premiums, t) * k;
  f.M_bullet_fascinations = count(RX.fascinations, t) * k;
  f.M_dimensionalize = count(RX.dimensionalize, t) * k;
  f.M_usp = count(RX.usp, t) * k;
  // Carlton
  f.C_power_words = count(RX.power, t) * k;
  f.C_lead_power = count(RX.leadPower, L);
  f.C_close_commands = count(RX.commands, C);
  f.C_what_to_do = count(RX.whatToDo, C);
  f.C_who_i_am_early = RX.whoIAm.test(L) ? 1 : 0;
  // Cialdini and Pre-Suasion
  f.Ci_reciprocity = count(RX.reciprocity, t) * k;
  f.Ci_commitment = count(RX.commitment, t) * k;
  f.Ci_social_proof = count(RX.socialProof, t) * k;
  f.Ci_authority = count(RX.authority, t) * k;
  f.Ci_liking = count(RX.liking, t) * k;
  f.Ci_scarcity = count(RX.scarcity, t) * k;
  f.Ci_close_scarcity = count(RX.closeScarcity, C);
  f.Ci_unity = count(RX.unity, t) * k;
  f.Ci_because = count(RX.because, t) * k;
  f.P_open_you = count(RX.openYou, O);
  f.P_open_question = O.split("?").length - 1;
  f.P_open_mystery = count(RX.openMystery, O);
  f.P_open_number = count(RX.digit, O);
  f.P_open_threat = count(RX.openThreat, O);
  // Evaldo Albuquerque
  const tLen = cpLen(t);
  const pos: number[] = [];
  for (const [name, re, first] of RX.ev) {
    f[`E_${name}`] = count(re, t) * k;
    pos.push(firstPos(first, t, tLen));
  }
  const ok = pos.map((p, i) => [i, p] as const).filter(([, p]) => !Number.isNaN(p));
  f.E_questions_answered = ok.length;
  f.E_in_order = ok.length >= 4 ? spearman(ok.map(([i]) => i), ok.map(([, p]) => p)) : 0;
  f.E_new_opportunity = count(RX.newOpportunity, L);
  f.E_one_thing = count(RX.oneThing, t) * k;
  f.E_us_vs_them_lead = count(BLAME, L);
  f.is_backend = bucket === "be" ? 1 : 0;
  f.log_words = Math.log10(w);
  return f;
}

/** Model input: Python's `.replace([inf, -inf], nan).fillna(0)` applied to `lessons()`. */
export function bookTraits(text: string, bucket: Bucket): Traits {
  const raw = lessons(text, bucket);
  const out: Traits = {};
  for (const [key, v] of Object.entries(raw)) out[key] = Number.isFinite(v) ? v : 0;
  return out;
}
