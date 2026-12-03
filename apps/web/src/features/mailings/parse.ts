/**
 * Reporting → Mailings: the "Agora Mailing Data" sheet → sends and offer lines (pure, no database).
 *
 * The sheet has one row per send × offer code. Mailed, opens and the click rates repeat on every offer row of a send;
 * revenue and link clicks belong to the offer. So rows are grouped into one send (mail date + list code + subject +
 * Mailed: the same subject can go to the same list twice in a day) holding the counts once, with an offer line per code.
 * Rates in the sheet are ratios (0.27 = 27%). "Opened %" is opens ÷ delivered (the Mapping tab's "Clicks / Mailed" is a
 * typo). "Total Clicked (Link)" counts raw link clicks per offer and is never used in rates.
 */
import { normalizeCode } from "../../../../../modules/promo-studio/performance";
import { cellText, headerKey, parseCount, parseMoneyCents, parseSaleDate } from "../reporting/fields";

export const MAILING_COLUMNS = {
  mailDate: ["daymaildate", "maildate", "day", "date", "senddate"],
  subject: ["mailingsubject", "subject", "subjectline"],
  elist: ["mailingelist", "elist", "list", "mailinglist"],
  campaignType: ["mailingcampaigntype", "campaigntype", "sendtype"],
  affiliate: ["affiliate", "sender", "sendingaffiliate"],
  offer: ["offercode", "offer"],
  itemAffiliate: ["affiliateitem", "offeraffiliate", "itemaffiliate"],
  listType: ["mailingelisttype", "elisttype", "listtype"],
  clickRate: ["clickeddelivered", "clickrate", "clickeddeliveredpct"],
  revenue: ["totalgrossrevenue", "grossrevenue", "revenue"],
  mailed: ["mailed", "sent", "delivered"],
  openRate: ["opened", "openrate", "openedpct"],
  clickToOpen: ["clickedclicksopens", "ctor", "clicktoopen"],
  opens: ["totalopened", "opens"],
  linkClicks: ["totalclickedlink", "totalclicked", "linkclicks"],
} as const;
type Column = keyof typeof MAILING_COLUMNS;
const REQUIRED: { key: Column; label: string }[] = [
  { key: "mailDate", label: "Day(Mail Date)" },
  { key: "subject", label: "Mailing Subject" },
  { key: "elist", label: "Mailing e-List" },
  { key: "mailed", label: "Mailed" },
];

export type ParsedOffer = { offerRaw: string; offerCode: string; codeKey: string; itemAffiliateRaw: string; revenueCents: number; linkClicks: number };
export type ParsedSend = {
  key: string;
  mailDate: string;
  subject: string;
  subjectKey: string;
  elistRaw: string;
  listCode: string;
  listName: string;
  campaignType: string;
  listType: string;
  affiliateRaw: string;
  mailed: number;
  opens: number;
  clicks: number;
  openRate: number | null;
  clickRate: number | null;
  clickToOpen: number | null;
  revenueCents: number;
  offers: ParsedOffer[];
};

/** "WEALTHRE - Wealthy Retirement" → { code: "WEALTHRE", name: "Wealthy Retirement" }. No dash: the whole text is the code. */
export function splitCodeName(value: string): { code: string; name: string } {
  const text = value.trim();
  const at = text.indexOf(" - ");
  if (at < 0) return { code: text.toUpperCase(), name: "" };
  return { code: text.slice(0, at).trim().toUpperCase(), name: text.slice(at + 3).trim() };
}

/**
 * A subject as people should read it: merge tags ({{…}}) and a tag cut off by the sheet's cell limit removed. Some
 * subjects are nothing but personalization code; they read as empty ("(no subject)").
 */
export function displaySubject(subject: string): string {
  return subject
    .replace(/\{\{#assign[^}]*\}\}[\s\S]*?\{\{\/assign\}\}/g, " ")
    .replace(/\{\{[^}]*\}\}/g, " ")
    .replace(/\{\{.*$/s, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** A subject for matching: merge tags ({{…}}), emoji and punctuation removed, lower case, single spaces. */
export function subjectKey(subject: string): string {
  return displaySubject(subject)
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9$%]+/g, " ")
    .trim()
    .slice(0, 300);
}

/** "0.27", "27%", 0.27 → 0.27 (a ratio). Null when blank or unreadable. */
export function parseRatio(value: unknown): number | null {
  if (value == null || value === "") return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const text = String(value).trim();
  const percent = text.endsWith("%");
  const n = Number(text.replace(/[%,\s]/g, ""));
  if (!Number.isFinite(n) || text === "") return null;
  return percent ? n / 100 : n;
}

export type ParseResult = { sends: ParsedSend[]; missing: string[]; rows: number; skipped: number; dates: string[] };

/** Sheet cells (header row first) → sends with their offer lines. */
export function parseMailingSheet(values: unknown[][]): ParseResult {
  const headers = (values[0] ?? []).map((h) => headerKey(cellText(h)));
  const index = Object.fromEntries(
    (Object.keys(MAILING_COLUMNS) as Column[]).map((key) => [key, headers.findIndex((h) => (MAILING_COLUMNS[key] as readonly string[]).includes(h))]),
  ) as Record<Column, number>;
  const missing = REQUIRED.filter((r) => index[r.key] < 0).map((r) => r.label);
  if (missing.length) return { sends: [], missing, rows: 0, skipped: 0, dates: [] };
  const sends = new Map<string, ParsedSend>();
  let rows = 0;
  let skipped = 0;
  for (const cells of values.slice(1)) {
    const raw = (key: Column) => (index[key] < 0 ? undefined : cells?.[index[key]]);
    const text = (key: Column) => cellText(raw(key));
    const mailDate = parseSaleDate(raw("mailDate"));
    const subject = text("subject");
    const elistRaw = text("elist");
    const mailed = parseCount(raw("mailed"));
    if (!mailDate || !elistRaw || mailed == null) {
      if (cells?.some((c) => cellText(c) !== "")) skipped += 1;
      continue;
    }
    rows += 1;
    const { code: listCode, name: listName } = splitCodeName(elistRaw);
    const sKey = subjectKey(subject);
    const key = `${mailDate}|${listCode}|${sKey}|${mailed}`;
    let send = sends.get(key);
    if (!send) {
      const clickRate = parseRatio(raw("clickRate"));
      const openRate = parseRatio(raw("openRate"));
      const opens = parseCount(raw("opens")) ?? 0;
      send = {
        key,
        mailDate,
        subject,
        subjectKey: sKey,
        elistRaw,
        listCode,
        listName,
        campaignType: text("campaignType"),
        listType: text("listType").toUpperCase(),
        affiliateRaw: text("affiliate"),
        mailed,
        opens: opens || (openRate != null ? Math.round(openRate * mailed) : 0),
        clicks: clickRate != null ? Math.round(clickRate * mailed) : 0,
        openRate,
        clickRate,
        clickToOpen: parseRatio(raw("clickToOpen")),
        revenueCents: 0,
        offers: [],
      };
      sends.set(key, send);
    }
    const offerRaw = text("offer");
    const offerCode = splitCodeName(offerRaw).code;
    const codeKey = normalizeCode(offerCode);
    const revenueCents = parseMoneyCents(raw("revenue")) ?? 0;
    const linkClicks = parseCount(raw("linkClicks")) ?? 0;
    send.revenueCents += revenueCents;
    if (!codeKey) continue;
    const existing = send.offers.find((o) => o.codeKey === codeKey);
    if (existing) {
      // The same offer twice in one send: add them up.
      existing.revenueCents += revenueCents;
      existing.linkClicks += linkClicks;
    } else {
      send.offers.push({ offerRaw, offerCode, codeKey, itemAffiliateRaw: text("itemAffiliate"), revenueCents, linkClicks });
    }
  }
  const list = [...sends.values()];
  return { sends: list, missing: [], rows, skipped, dates: [...new Set(list.map((s) => s.mailDate))].sort() };
}

/** Weighted totals over sends: rates are total ÷ total (a big send outweighs a small one), never averaged percents. */
export function mailingTotals(sends: readonly { mailed: number; opens: number; clicks: number; revenueCents: number | bigint }[]) {
  const t = { sends: 0, mailed: 0, opens: 0, clicks: 0, revenueCents: 0 };
  for (const s of sends) {
    t.sends += 1;
    t.mailed += s.mailed;
    t.opens += s.opens;
    t.clicks += s.clicks;
    t.revenueCents += Number(s.revenueCents);
  }
  return {
    ...t,
    openRate: t.mailed ? t.opens / t.mailed : null,
    clickRate: t.mailed ? t.clicks / t.mailed : null,
    clickToOpen: t.opens ? t.clicks / t.opens : null,
    revenuePerThousandCents: t.mailed ? Math.round((t.revenueCents / t.mailed) * 1000) : null,
  };
}
