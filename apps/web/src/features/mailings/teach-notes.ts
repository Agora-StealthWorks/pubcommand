/**
 * Master Brain notes from Agora's mailing results (Reporting → Mailings), built without AI so the Brain learns what
 * works on each list: rates by campaign type against the 90 days before, the best subjects, and which offers earn on
 * which list. Pure: the job (`teach.ts`) loads the rows and writes the notes.
 *
 * Numbers are rounded (rates to 0.1 point, revenue per 1,000 to the dollar, revenue to $100) and every table is
 * sorted with a tiebreak, so the same rows always give the same note. Notes carry their window dates, so they change weekly.
 */
import { displaySubject } from "./parse";

export const TEACH_SOURCE = "mailings";
export const TEACH_FOLDER = "Send results";
/** Days in each window; the window ends on a Sunday at least 4 days back so late revenue has settled. */
export const WINDOW_DAYS = 90;
/** A list needs this many sends in the window for its own note. */
export const MIN_LIST_SENDS = 3;
/** A subject needs this many mailed to rank, so a tiny test send cannot top the list. */
export const MIN_SUBJECT_MAILED = 2_000;

export const listKey = (listId: string) => `mailings:list:${listId}`;
export const publicationKey = (publicationId: string) => `mailings:publication:${publicationId}`;
export const benchmarksKey = (market: "financial" | "health") => `mailings:benchmarks:${market}`;

export type TeachSend = {
  id: string;
  mailDate: string;
  subject: string;
  listId: string | null;
  publicationId: string | null;
  sender: string;
  market: "financial" | "health";
  campaignType: string;
  listType: string;
  mailed: number;
  opens: number;
  clicks: number;
  revenueCents: number;
};
export type TeachOffer = { sendId: string; offerCode: string; codeKey: string; owner: string; revenueCents: number };
export type TeachList = { id: string; name: string; publicationId: string | null; publicationName: string; pubCode: string; publisherName: string; niche: "finance" | "health" };
export type TeachPublication = { id: string; name: string; code: string; publisherName: string; niche: "finance" | "health"; recordNoteTitle: string | null };
export type NoteDraft = { key: string; title: string; folder: string; niche: string; body: string; meta: Record<string, unknown> };

type Totals = { sends: number; mailed: number; opens: number; clicks: number; revenueCents: number };

/** The window: 90 days ending on the last Sunday at least 4 days before `today`, and the 90 days before it. */
export function teachWindows(today: string): { start: string; end: string; priorStart: string; priorEnd: string } {
  const base = new Date(`${today}T12:00:00Z`);
  base.setUTCDate(base.getUTCDate() - 4);
  base.setUTCDate(base.getUTCDate() - base.getUTCDay());
  const shift = (d: Date, days: number) => new Date(d.getTime() + days * 86_400_000).toISOString().slice(0, 10);
  return { end: shift(base, 0), start: shift(base, -(WINDOW_DAYS - 1)), priorEnd: shift(base, -WINDOW_DAYS), priorStart: shift(base, -(2 * WINDOW_DAYS - 1)) };
}

function sum(sends: readonly TeachSend[]): Totals {
  const t: Totals = { sends: 0, mailed: 0, opens: 0, clicks: 0, revenueCents: 0 };
  for (const s of sends) {
    t.sends += 1;
    t.mailed += s.mailed;
    t.opens += s.opens;
    t.clicks += s.clicks;
    t.revenueCents += s.revenueCents;
  }
  return t;
}

const rate = (part: number, whole: number) => (whole > 0 ? part / whole : null);
const pct = (value: number | null) => (value == null ? "—" : `${(Math.round(value * 1000) / 10).toFixed(1)}%`);
const rpmCents = (t: { revenueCents: number; mailed: number }) => (t.mailed > 0 ? (t.revenueCents / t.mailed) * 1000 : null);
const usd = (cents: number | null) => (cents == null ? "—" : `$${Math.round(cents / 100).toLocaleString("en-US")}`);
const usd100 = (cents: number) => `$${(Math.round(cents / 10_000) * 100).toLocaleString("en-US")}`;
const count = (n: number) => n.toLocaleString("en-US");
const cell = (s: string) => s.replace(/\|/g, "/").replace(/\s+/g, " ").trim() || "—";
/** Safe in a folder path and in a [[link]]: no / \ # | [ ]. */
const clean = (s: string) => s.replace(/[/\\#|[\]]/g, "-").replace(/\s+/g, " ").trim() || "Unknown";

/** "▲ 0.4 pts" against the prior window, or "new" when there was nothing before. */
function change(now: number | null, before: number | null, unit: "pts" | "usd"): string {
  if (now == null) return "—";
  if (before == null) return "new";
  if (unit === "pts") {
    const d = Math.round((now - before) * 1000) / 10;
    return d === 0 ? "same" : `${d > 0 ? "▲" : "▼"} ${Math.abs(d).toFixed(1)} pts`;
  }
  const d = Math.round((now - before) / 100);
  return d === 0 ? "same" : `${d > 0 ? "▲" : "▼"} $${Math.abs(d).toLocaleString("en-US")}`;
}

function summaryLine(now: Totals, before: Totals): string {
  return [
    `${count(now.sends)} sends, ${count(now.mailed)} mailed`,
    `open ${pct(rate(now.opens, now.mailed))} (${change(rate(now.opens, now.mailed), rate(before.opens, before.mailed), "pts")})`,
    `click ${pct(rate(now.clicks, now.mailed))} (${change(rate(now.clicks, now.mailed), rate(before.clicks, before.mailed), "pts")})`,
    `revenue ${usd100(now.revenueCents)}`,
    `per 1,000 mailed ${usd(rpmCents(now))} (${change(rpmCents(now), rpmCents(before), "usd")})`,
  ].join(" · ");
}

function byCampaignType(now: readonly TeachSend[], before: readonly TeachSend[]): string[] {
  const types = [...new Set(now.map((s) => s.campaignType || "(none)"))].sort();
  const rows = types
    .map((type) => {
      const n = sum(now.filter((s) => (s.campaignType || "(none)") === type));
      const b = sum(before.filter((s) => (s.campaignType || "(none)") === type));
      return { type, n, b };
    })
    .sort((a, b) => b.n.mailed - a.n.mailed || a.type.localeCompare(b.type));
  return [
    "| campaign type | sends | mailed | open | click | per 1,000 mailed | vs the 90 days before |",
    "| --- | --- | --- | --- | --- | --- | --- |",
    ...rows.map(({ type, n, b }) => `| ${cell(type)} | ${count(n.sends)} | ${count(n.mailed)} | ${pct(rate(n.opens, n.mailed))} | ${pct(rate(n.clicks, n.mailed))} | ${usd(rpmCents(n))} | click ${change(rate(n.clicks, n.mailed), rate(b.clicks, b.mailed), "pts")}, per 1,000 ${change(rpmCents(n), rpmCents(b), "usd")} |`),
  ];
}

function topSubjects(sends: readonly TeachSend[], limit = 10): string[] {
  const ranked = sends
    .filter((s) => s.mailed >= MIN_SUBJECT_MAILED && displaySubject(s.subject))
    .map((s) => ({ s, click: s.clicks / s.mailed }))
    .sort((a, b) => b.click - a.click || b.s.mailed - a.s.mailed || a.s.id.localeCompare(b.s.id))
    .slice(0, limit);
  if (!ranked.length) return ["No send was big enough to rank yet."];
  return [
    "| mail date | subject | campaign type | mailed | open | click | per 1,000 mailed |",
    "| --- | --- | --- | --- | --- | --- | --- |",
    ...ranked.map(({ s }) => `| ${s.mailDate} | ${cell(displaySubject(s.subject))} | ${cell(s.campaignType)} | ${count(s.mailed)} | ${pct(rate(s.opens, s.mailed))} | ${pct(rate(s.clicks, s.mailed))} | ${usd(rpmCents(s))} |`),
  ];
}

/** Offers on these sends: revenue per 1,000 mailed counts the mailed of the sends that carried the offer. */
function offerFit(sends: readonly TeachSend[], offers: readonly TeachOffer[], promoTitles: ReadonlyMap<string, string>, limit = 10): string[] {
  const byId = new Map(sends.map((s) => [s.id, s]));
  const groups = new Map<string, { code: string; owner: string; codeKey: string; sends: Set<string>; mailed: number; revenueCents: number }>();
  for (const o of offers) {
    const send = byId.get(o.sendId);
    if (!send) continue;
    const g = groups.get(o.codeKey) ?? { code: o.offerCode, owner: o.owner, codeKey: o.codeKey, sends: new Set<string>(), mailed: 0, revenueCents: 0 };
    if (!g.sends.has(send.id)) {
      g.sends.add(send.id);
      g.mailed += send.mailed;
    }
    g.revenueCents += o.revenueCents;
    groups.set(o.codeKey, g);
  }
  const ranked = [...groups.values()]
    .filter((g) => g.revenueCents > 0)
    .sort((a, b) => (rpmCents(b) ?? 0) - (rpmCents(a) ?? 0) || b.revenueCents - a.revenueCents || a.code.localeCompare(b.code))
    .slice(0, limit);
  if (!ranked.length) return ["No offer earned on these sends in the window."];
  return [
    "| offer | offer owner | promo | sends | revenue | per 1,000 mailed |",
    "| --- | --- | --- | --- | --- | --- |",
    ...ranked.map((g) => `| ${cell(g.code)} | ${cell(g.owner)} | ${g.codeKey && promoTitles.get(g.codeKey) ? cell(promoTitles.get(g.codeKey)!) : "—"} | ${count(g.sends.size)} | ${usd100(g.revenueCents)} | ${usd(rpmCents(g))} |`),
  ];
}

const HOW =
  "Rates are total opens or unique clickers ÷ total mailed (weighted, never averaged). Revenue is Agora's gross revenue on the send's offers. From Agora's mailing sheet (Reporting → Mailings); rewritten every Monday.";

type Window = ReturnType<typeof teachWindows>;
const inWindow = (s: TeachSend, from: string, to: string) => s.mailDate >= from && s.mailDate <= to;

/** One note per registry list with enough sends: what works on this list. */
export function listNote(list: TeachList, sends: readonly TeachSend[], offers: readonly TeachOffer[], promoTitles: ReadonlyMap<string, string>, w: Window, publicationNoteTitle: string | null): NoteDraft | null {
  const mine = sends.filter((s) => s.listId === list.id);
  const now = mine.filter((s) => inWindow(s, w.start, w.end));
  if (now.length < MIN_LIST_SENDS) return null;
  const before = mine.filter((s) => inWindow(s, w.priorStart, w.priorEnd));
  const title = `Send results (list): ${clean(list.name)}${list.pubCode ? ` (${clean(list.pubCode)})` : ""}`;
  const lines = [
    `list: ${list.name} · publication: ${list.publicationName || "—"}${list.pubCode ? ` (${list.pubCode})` : ""} · publisher: ${list.publisherName}`,
    `window: ${w.start} to ${w.end} (90 days), compared with ${w.priorStart} to ${w.priorEnd}`,
    "",
    "## Summary",
    summaryLine(sum(now), sum(before)),
    "",
    "## By campaign type",
    ...byCampaignType(now, before),
    "",
    "## Best subjects (by click rate)",
    ...topSubjects(now),
    "",
    "## Offers that earn on this list",
    ...offerFit(now, offers, promoTitles),
    "",
    publicationNoteTitle ? `Publication: [[${publicationNoteTitle}]]` : "",
    HOW,
  ].filter((line, i, all) => line !== "" || all[i - 1] !== "");
  return { key: listKey(list.id), title, folder: `${TEACH_FOLDER}/${clean(list.publisherName)}`, niche: list.niche, body: lines.join("\n"), meta: { window: w, sends: now.length } };
}

/** One note per registry publication: its lists side by side and its campaign types. */
export function publicationNote(pub: TeachPublication, lists: readonly TeachList[], sends: readonly TeachSend[], w: Window): NoteDraft | null {
  const mine = sends.filter((s) => s.publicationId === pub.id);
  const now = mine.filter((s) => inWindow(s, w.start, w.end));
  if (now.length < MIN_LIST_SENDS) return null;
  const before = mine.filter((s) => inWindow(s, w.priorStart, w.priorEnd));
  const listRows = lists
    .filter((l) => l.publicationId === pub.id)
    .map((l) => ({ l, t: sum(now.filter((s) => s.listId === l.id)) }))
    .filter((r) => r.t.sends > 0)
    .sort((a, b) => b.t.mailed - a.t.mailed || a.l.name.localeCompare(b.l.name));
  const lines = [
    `publication: ${pub.name}${pub.code ? ` (${pub.code})` : ""} · publisher: ${pub.publisherName}`,
    `window: ${w.start} to ${w.end} (90 days), compared with ${w.priorStart} to ${w.priorEnd}`,
    "",
    "## Summary",
    summaryLine(sum(now), sum(before)),
    "",
    "## By campaign type",
    ...byCampaignType(now, before),
    "",
    "## Lists",
    ...(listRows.length
      ? [
          "| list | sends | mailed | open | click | per 1,000 mailed |",
          "| --- | --- | --- | --- | --- | --- |",
          ...listRows.map(({ l, t }) => `| ${cell(l.name)} | ${count(t.sends)} | ${count(t.mailed)} | ${pct(rate(t.opens, t.mailed))} | ${pct(rate(t.clicks, t.mailed))} | ${usd(rpmCents(t))} |`),
        ]
      : ["Sends are linked to the publication, not to one of its lists."]),
    "",
    pub.recordNoteTitle ? `Publication record: [[${pub.recordNoteTitle}]]` : "",
    HOW,
  ].filter((line, i, all) => line !== "" || all[i - 1] !== "");
  return { key: publicationKey(pub.id), title: `Send results (publication): ${clean(pub.name)}${pub.code ? ` (${clean(pub.code)})` : ""}`, folder: `${TEACH_FOLDER}/${clean(pub.publisherName)}`, niche: pub.niche, body: lines.join("\n"), meta: { window: w, sends: now.length } };
}

/** "What good looks like": rates by campaign type × list type, and by sender, for one market. */
export function benchmarksNote(market: "financial" | "health", sends: readonly TeachSend[], w: Window): NoteDraft | null {
  const now = sends.filter((s) => s.market === market && inWindow(s, w.start, w.end));
  if (!now.length) return null;
  const table = (label: string, keyOf: (s: TeachSend) => string) => {
    const keys = [...new Set(now.map(keyOf))];
    const rows = keys.map((k) => ({ k, t: sum(now.filter((s) => keyOf(s) === k)) })).sort((a, b) => b.t.mailed - a.t.mailed || a.k.localeCompare(b.k));
    return [
      `| ${label} | sends | mailed | open | click | per 1,000 mailed |`,
      "| --- | --- | --- | --- | --- | --- |",
      ...rows.map(({ k, t }) => `| ${cell(k)} | ${count(t.sends)} | ${count(t.mailed)} | ${pct(rate(t.opens, t.mailed))} | ${pct(rate(t.clicks, t.mailed))} | ${usd(rpmCents(t))} |`),
    ];
  };
  const name = market === "health" ? "Health" : "Financial";
  const lines = [
    `market: ${name} · window: ${w.start} to ${w.end} (90 days)`,
    "",
    "## Overall",
    summaryLine(sum(now), sum(sends.filter((s) => s.market === market && inWindow(s, w.priorStart, w.priorEnd)))),
    "",
    "## By campaign type and list type",
    ...table("campaign type · list type", (s) => `${s.campaignType || "(none)"} · ${s.listType || "(none)"}`),
    "",
    "## By sender",
    ...table("sender", (s) => s.sender || "(unknown)"),
    "",
    "Use these to judge one send: a click rate well above its campaign type's line is a strong subject or offer.",
    HOW,
  ];
  return { key: benchmarksKey(market), title: `Send results: what good looks like (${name})`, folder: TEACH_FOLDER, niche: market === "health" ? "health" : "finance", body: lines.join("\n"), meta: { window: w, sends: now.length } };
}

export const QUIET_BODY = `Fewer than ${MIN_LIST_SENDS} sends in the last 90 days, so there are no current results to learn from. The note comes back with numbers when there are more sends.\n\n${HOW}`;

/**
 * The body a list or publication note gets when it has too few sends in the window. It carries no dates, so a quiet
 * note is written once and then left alone.
 */
export function quietNote(previous: { key: string; title: string; folder: string | null; niche: string }, w: Window): NoteDraft {
  return { key: previous.key, title: previous.title, folder: previous.folder ?? TEACH_FOLDER, niche: previous.niche, body: QUIET_BODY, meta: { quietSince: w.end, sends: 0 } };
}
