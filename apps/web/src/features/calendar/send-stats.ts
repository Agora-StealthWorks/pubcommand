/**
 * Calendar send stats from the Reporting app's mailing data (`mailing_sends`, Agora's daily mailing sheet). Nothing
 * is imported or copied: an issue's stats are worked out at read time from the sends matched to it
 * (modules/editorial/stats.ts `matchSendsToIssues`: mail date + publication, subject line as the tie-breaker).
 *
 * Which sends a brand sees: only those of its own publications. A send's registry publication (`publication_id`)
 * stands for a Calendar publication code when the registry publication is linked to the brand's Publication Setup
 * record, else when it carries the same pub code and belongs to this brand or organization in the registry. Access
 * follows Reporting (send-stats-access.ts: the app, `reporting.read`, a finance or health brand) and its market rule;
 * callers check it and pass the market.
 * SQL is inline with plain parameters (AGENTS.md: no Prisma.sql fragments). No promo table is read here, so draft
 * promos never count.
 */
import { platformTx, tenantDb } from "@pubcommand/db";
import { fromDay, toDay } from "../../../../../modules/editorial/dates";
import { matchSendsToIssues, sendsByIssue, sumSends, type IssueSendStats, type MailingSendRow, type MatchableIssue } from "../../../../../modules/editorial/stats";
import { displaySubject } from "../mailings/parse";
import { MAILS } from "../mailings/queries";
import type { MarketKey } from "../reporting/view-options";

const MAX_SENDS = 20_000;

/**
 * The brand's registry publications, id → the Calendar publication code they stand for. Per code, a registry
 * publication linked to the brand's Publication Setup record wins; else one tagged to the brand; else one of the
 * organization's publishers. Codes are compared upper case.
 */
export async function brandRegistryPublications(organizationId: string, brandId: string): Promise<Map<string, string>> {
  const db = tenantDb(organizationId);
  const [pubs, issueCodes] = await Promise.all([
    db.calendarPublication.findMany({ where: { brandId }, select: { code: true }, take: 2000 }),
    db.calendarIssue.findMany({ where: { brandId, deletedAt: null }, select: { publicationCode: true }, distinct: ["publicationCode"], take: 2000 }),
  ]);
  const codes = [...new Set([...pubs.map((p) => p.code), ...issueCodes.map((i) => i.publicationCode)].map((c) => c.trim().toUpperCase()).filter(Boolean))];
  const rows = await platformTx((tx) =>
    tx.$queryRawUnsafe<{ id: string; code: string; rank: number }[]>(
      `SELECT p.id::text AS id, upper(COALESCE(cp.code, p.code)) AS code,
              CASE WHEN cp.id IS NOT NULL THEN 0 WHEN p.linked_brand_id = $1::uuid OR b.linked_brand_id = $1::uuid THEN 1 ELSE 2 END AS rank
       FROM ispy_publications p
       JOIN ispy_publishers pr ON pr.id = p.publisher_id AND pr.deleted_at IS NULL
       LEFT JOIN calendar_publications cp ON cp.id = p.linked_calendar_publication_id AND cp.brand_id = $1::uuid AND cp.organization_id = $2::uuid
       LEFT JOIN ispy_brands b ON b.id = p.brand_id AND b.deleted_at IS NULL
       WHERE p.deleted_at IS NULL
         AND (cp.id IS NOT NULL
              OR (p.linked_calendar_publication_id IS NULL AND upper(p.code) = ANY($3::text[])
                  AND (p.linked_brand_id = $1::uuid OR b.linked_brand_id = $1::uuid OR p.linked_organization_id = $2::uuid OR pr.linked_organization_id = $2::uuid)))`,
      brandId,
      organizationId,
      codes,
    ),
  );
  const best = new Map<string, number>();
  for (const r of rows) best.set(r.code, Math.min(best.get(r.code) ?? 9, Number(r.rank)));
  return new Map(rows.filter((r) => Number(r.rank) === best.get(r.code)).map((r) => [r.id, r.code]));
}

export type BrandSend = MailingSendRow & { listName: string };

/** The brand's publications' sends mailed between two days (inclusive), in the viewer's Reporting market. */
export async function loadBrandSends(input: { organizationId: string; brandId: string; market: MarketKey; from: string; to: string; pubCode?: string }): Promise<BrandSend[]> {
  const registry = await brandRegistryPublications(input.organizationId, input.brandId);
  const ids = [...registry.entries()].filter(([, code]) => !input.pubCode || code === input.pubCode.toUpperCase()).map(([id]) => id);
  if (!ids.length) return [];
  const values: unknown[] = [ids, input.from, input.to];
  const market = input.market === "all" ? "" : ` AND mails.market = $${values.push(input.market)}`;
  const rows = await platformTx((tx) =>
    tx.$queryRawUnsafe<{ id: string; mail_date: Date; subject: string; publication_id: string; list_code: string; list_name: string; campaign_type: string; mailed: number; opens: number; clicks: number; revenue_cents: bigint }[]>(
      `SELECT mails.id::text AS id, mails.mail_date, mails.subject, mails.publication_id::text AS publication_id, mails.list_code, mails.list_name,
              mails.campaign_type, mails.mailed, mails.opens, mails.clicks, mails.revenue_cents
       FROM ${MAILS}
       WHERE mails.publication_id = ANY($1::uuid[]) AND mails.mail_date BETWEEN $2::date AND $3::date${market}
       ORDER BY mails.mail_date, mails.id LIMIT ${MAX_SENDS}`,
      ...values,
    ),
  );
  return rows.map((r) => ({
    id: r.id,
    day: r.mail_date.toISOString().slice(0, 10),
    pubCode: registry.get(r.publication_id) ?? "",
    subject: displaySubject(r.subject),
    listCode: r.list_code,
    listName: r.list_name ?? r.list_code,
    campaignType: r.campaign_type,
    mailed: Number(r.mailed),
    opens: Number(r.opens),
    clicks: Number(r.clicks),
    revenueCents: Number(r.revenue_cents),
  }));
}

type IssueRow = MatchableIssue & { issueType: string | null; writer: string | null };

async function loadIssues(organizationId: string, brandId: string, from: string, to: string, pubCode?: string): Promise<IssueRow[]> {
  const rows = await tenantDb(organizationId).calendarIssue.findMany({
    where: { brandId, deletedAt: null, mailDate: { gte: fromDay(from)!, lte: fromDay(to)! }, ...(pubCode ? { publicationCode: pubCode } : {}) },
    select: { id: true, publicationCode: true, mailDate: true, title: true, subjectLines: true, issueType: true, writer: true },
    take: 10_000,
  });
  return rows.map((r) => ({ ...r, mailDate: toDay(r.mailDate) }));
}

export type MatchedRange = {
  sends: BrandSend[];
  issues: IssueRow[];
  /** Send id → issue id. */
  issueOf: Map<string, string>;
  byIssue: Map<string, IssueSendStats>;
};

/** The brand's sends and issues between two days, matched. */
export async function matchedRange(input: { organizationId: string; brandId: string; market: MarketKey; from: string; to: string }): Promise<MatchedRange> {
  const [sends, issues] = await Promise.all([loadBrandSends(input), loadIssues(input.organizationId, input.brandId, input.from, input.to)]);
  const { matches } = matchSendsToIssues(sends, issues);
  const grouped = sendsByIssue(sends, matches);
  return {
    sends,
    issues,
    issueOf: new Map(matches.map((m) => [m.sendId, m.issueId])),
    byIssue: new Map([...grouped.entries()].map(([id, list]) => [id, sumSends(list)])),
  };
}

/** Stats for the issues on a page (the List's "Stats" chip): issue id → its sends' totals. */
export async function statsForIssues(input: { organizationId: string; brandId: string; market: MarketKey; issues: { id: string; mailDate: string | null }[] }): Promise<Map<string, IssueSendStats>> {
  const days = input.issues.map((i) => i.mailDate).filter((d): d is string => Boolean(d)).sort();
  if (!days.length) return new Map();
  const range = await matchedRange({ ...input, from: days[0]!, to: days[days.length - 1]! });
  return range.byIssue;
}

/** One issue's matched sends and their totals (the issue page). */
export async function issueSendStats(input: { organizationId: string; brandId: string; market: MarketKey; issue: { id: string; publicationCode: string; mailDate: string | null } }): Promise<{ stats: IssueSendStats; sends: BrandSend[] } | null> {
  const day = input.issue.mailDate;
  if (!day) return null;
  const [sends, issues] = await Promise.all([
    loadBrandSends({ ...input, from: day, to: day, pubCode: input.issue.publicationCode }),
    loadIssues(input.organizationId, input.brandId, day, day, input.issue.publicationCode),
  ]);
  const { matches } = matchSendsToIssues(sends, issues);
  const ids = new Set(matches.filter((m) => m.issueId === input.issue.id).map((m) => m.sendId));
  const mine = sends.filter((s) => ids.has(s.id));
  return mine.length ? { stats: sumSends(mine), sends: mine } : null;
}
