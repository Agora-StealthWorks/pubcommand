/**
 * Calendar send stats from the Reporting app's mailing data (`mailing_sends`, Agora's daily mailing sheet). Nothing
 * is imported or copied: an issue's stats are worked out at read time from the sends matched to it
 * (modules/editorial/stats.ts `matchSendsToIssues`: mail date + publication, subject line as the tie-breaker).
 *
 * Which sends a brand sees: only those of its own publications (`brandRegistryPublications`). Access follows Reporting
 * (send-stats-access.ts: the app, `reporting.read`, a finance or health brand) and its market rule; callers check it
 * and pass the market. Every read is bounded: issue stats load only the sends of the issues' own (publication, day)
 * keys, Analytics is summed in SQL by day and publication, and Analytics' Sends table is paged in SQL.
 * SQL is inline with plain parameters (AGENTS.md: no Prisma.sql fragments). No promo table is read here, so draft
 * promos never count.
 */
import { platformTx, tenantDb } from "@pubcommand/db";
import type { SendRow } from "../../../../../modules/editorial/analytics";
import { fromDay, toDay } from "../../../../../modules/editorial/dates";
import { matchSendsToIssues, sendsByIssue, sumSends, type IssueSendStats, type MailingSendRow, type MatchableIssue } from "../../../../../modules/editorial/stats";
import { displaySubject } from "../mailings/parse";
import { MAILS } from "../mailings/queries";
import type { MarketKey } from "../reporting/view-options";

type Scope = { organizationId: string; brandId: string; market: MarketKey };

/** Analytics' Sends table: sends per page. */
export const SENDS_PAGE_SIZE = 100;
/** The brand's registry publications (`brandRegistryPublications`), when the caller already looked them up. */
type WithRegistry = { registry?: Map<string, string> };
/** A safety cap for issue-keyed reads (several sends per issue at most, in practice). */
const MAX_KEYED_SENDS = 20_000;

/**
 * The brand's registry publications, id → the Calendar publication code they stand for. Per code, a registry
 * publication linked to the brand's Publication Setup record wins; else one tagged to the brand; else one of the
 * organization's that is tagged to no brand (a publication tagged to another brand of the organization is that
 * brand's, never this one's). Codes are compared upper case.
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
                  AND (p.linked_brand_id = $1::uuid OR b.linked_brand_id = $1::uuid
                       OR ((p.linked_organization_id = $2::uuid OR pr.linked_organization_id = $2::uuid)
                           AND COALESCE(p.linked_brand_id, b.linked_brand_id) IS NULL))))`,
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

type RawSend = { id: string; mail_date: Date; subject: string; publication_id: string; list_code: string; list_name: string; campaign_type: string; mailed: number; opens: number; clicks: number; revenue_cents: bigint };

const SEND_COLUMNS = `mails.id::text AS id, mails.mail_date, mails.subject, mails.publication_id::text AS publication_id, mails.list_code, mails.list_name,
              mails.campaign_type, mails.mailed, mails.opens, mails.clicks, mails.revenue_cents`;

function toSend(r: RawSend, registry: Map<string, string>): BrandSend {
  return {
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
  };
}

const marketFilter = (market: MarketKey, values: unknown[]) => (market === "all" ? "" : ` AND mails.market = $${values.push(market)}`);

/** The registry passed in (looked up once per request), else looked up now. */
const registryFor = (input: Scope & WithRegistry) => input.registry ?? brandRegistryPublications(input.organizationId, input.brandId);

export type SendsPage = { sends: BrandSend[]; total: number; page: number; pages: number };

/**
 * One page of the brand's publications' sends mailed between two days (inclusive), newest first (biggest first within
 * a day), paged in SQL: a COUNT for the total and LIMIT/OFFSET for the page. A page past the end shows the last one.
 */
export async function loadBrandSends(input: Scope & WithRegistry & { from: string; to: string; page?: number; pageSize?: number }): Promise<SendsPage> {
  const registry = await registryFor(input);
  const ids = [...registry.keys()];
  const size = Math.max(1, input.pageSize ?? SENDS_PAGE_SIZE);
  if (!ids.length) return { sends: [], total: 0, page: 1, pages: 1 };
  const values: unknown[] = [ids, input.from, input.to];
  const market = marketFilter(input.market, values);
  const where = `mails.publication_id = ANY($1::uuid[]) AND mails.mail_date BETWEEN $2::date AND $3::date${market}`;
  return platformTx(async (tx) => {
    const [{ n }] = await tx.$queryRawUnsafe<{ n: bigint }[]>(`SELECT COUNT(*)::bigint AS n FROM ${MAILS} WHERE ${where}`, ...values);
    const total = Number(n);
    const pages = Math.max(1, Math.ceil(total / size));
    const page = Math.min(pages, Math.max(1, Math.floor(input.page ?? 1) || 1));
    const paged = [...values, size, (page - 1) * size];
    const rows = total
      ? await tx.$queryRawUnsafe<RawSend[]>(
          `SELECT ${SEND_COLUMNS}
           FROM ${MAILS}
           WHERE ${where}
           ORDER BY mails.mail_date DESC, mails.mailed DESC, mails.id
           LIMIT $${paged.length - 1}::int OFFSET $${paged.length}::int`,
          ...paged,
        )
      : [];
    return { sends: rows.map((r) => toSend(r, registry)), total, page, pages };
  });
}

/**
 * Analytics: the brand's sends between two days summed in SQL by mail date and publication (never row by row), one
 * row per day and publication. Rates are worked out from these sums later.
 */
export async function brandDailyTotals(input: Scope & WithRegistry & { from: string; to: string }): Promise<SendRow[]> {
  const registry = await registryFor(input);
  const ids = [...registry.keys()];
  if (!ids.length) return [];
  const values: unknown[] = [ids, input.from, input.to];
  const market = marketFilter(input.market, values);
  const rows = await platformTx((tx) =>
    tx.$queryRawUnsafe<{ day: Date; publication_id: string; sends: bigint; mailed: bigint; opens: bigint; clicks: bigint; revenue: bigint }[]>(
      `SELECT mails.mail_date AS day, mails.publication_id::text AS publication_id, COUNT(*)::bigint AS sends,
              SUM(mails.mailed)::bigint AS mailed, SUM(mails.opens)::bigint AS opens, SUM(mails.clicks)::bigint AS clicks,
              SUM(mails.revenue_cents)::bigint AS revenue
       FROM ${MAILS}
       WHERE mails.publication_id = ANY($1::uuid[]) AND mails.mail_date BETWEEN $2::date AND $3::date${market}
       GROUP BY mails.mail_date, mails.publication_id`,
      ...values,
    ),
  );
  return rows.map((r) => ({
    day: r.day.toISOString().slice(0, 10),
    pub: registry.get(r.publication_id) ?? "",
    sends: Number(r.sends),
    mailed: Number(r.mailed),
    opens: Number(r.opens),
    clicks: Number(r.clicks),
    revenue: Number(r.revenue) / 100,
  }));
}

type IssueRow = MatchableIssue & { issueType: string | null; writer: string | null };
const ISSUE_SELECT = { id: true, publicationCode: true, mailDate: true, title: true, subjectLines: true, issueType: true, writer: true } as const;

async function loadIssues(organizationId: string, brandId: string, from: string, to: string): Promise<IssueRow[]> {
  const rows = await tenantDb(organizationId).calendarIssue.findMany({
    where: { brandId, deletedAt: null, mailDate: { gte: fromDay(from)!, lte: fromDay(to)! } },
    select: ISSUE_SELECT,
    take: 10_000,
  });
  return rows.map((r) => ({ ...r, mailDate: toDay(r.mailDate) }));
}

/** Every live issue on these (publication code, day) keys: the tie-breaker needs all of a key's issues. */
async function issuesOnKeys(organizationId: string, brandId: string, keys: { code: string; day: string }[]): Promise<IssueRow[]> {
  if (!keys.length) return [];
  const wanted = new Set(keys.map((k) => `${k.code.toUpperCase()}|${k.day}`));
  const days = [...new Set(keys.map((k) => k.day))];
  const codes = [...new Set(keys.map((k) => k.code))];
  const rows = await tenantDb(organizationId).calendarIssue.findMany({
    where: { brandId, deletedAt: null, publicationCode: { in: codes }, mailDate: { in: days.map((d) => fromDay(d)!) } },
    select: ISSUE_SELECT,
    take: 10_000,
  });
  return rows.map((r) => ({ ...r, mailDate: toDay(r.mailDate) })).filter((r) => r.mailDate && wanted.has(`${r.publicationCode.toUpperCase()}|${r.mailDate}`));
}

/** The sends on exactly these (publication code, day) keys: one (registry publication, day) pair per key. */
async function sendsOnKeys(scope: Scope, registry: Map<string, string>, keys: { code: string; day: string }[]): Promise<BrandSend[]> {
  const byCode = new Map<string, string[]>();
  for (const [id, code] of registry) byCode.set(code, [...(byCode.get(code) ?? []), id]);
  const pairs = new Map<string, [string, string]>();
  for (const k of keys) for (const id of byCode.get(k.code.toUpperCase()) ?? []) pairs.set(`${id}|${k.day}`, [id, k.day]);
  if (!pairs.size) return [];
  const list = [...pairs.values()];
  const values: unknown[] = [list.map(([id]) => id), list.map(([, day]) => day)];
  const market = marketFilter(scope.market, values);
  const rows = await platformTx((tx) =>
    tx.$queryRawUnsafe<RawSend[]>(
      `SELECT ${SEND_COLUMNS}
       FROM ${MAILS}
       JOIN unnest($1::uuid[], $2::date[]) AS k(publication_id, mail_date) ON k.publication_id = mails.publication_id AND k.mail_date = mails.mail_date
       WHERE TRUE${market}
       ORDER BY mails.mail_date DESC, mails.id LIMIT ${MAX_KEYED_SENDS}`,
      ...values,
    ),
  );
  return rows.map((r) => toSend(r, registry));
}

export type IssueMatches = { sends: BrandSend[]; issues: IssueRow[]; bySend: Map<string, string>; byIssueSends: Map<string, BrandSend[]>; byIssue: Map<string, IssueSendStats> };

function matchUp(sends: BrandSend[], issues: IssueRow[]): IssueMatches {
  const { matches } = matchSendsToIssues(sends, issues);
  const grouped = sendsByIssue(sends, matches);
  return {
    sends,
    issues,
    bySend: new Map(matches.map((m) => [m.sendId, m.issueId])),
    byIssueSends: grouped,
    byIssue: new Map([...grouped.entries()].map(([id, list]) => [id, sumSends(list)])),
  };
}

/** Issues with these ids, matched to the sends on their own (publication, day) keys only. */
export async function matchIssues(input: Scope & { issues: { publicationCode: string; mailDate: string | null }[] }): Promise<IssueMatches> {
  const keys = input.issues.filter((i): i is { publicationCode: string; mailDate: string } => Boolean(i.mailDate)).map((i) => ({ code: i.publicationCode, day: i.mailDate }));
  if (!keys.length) return matchUp([], []);
  const registry = await brandRegistryPublications(input.organizationId, input.brandId);
  const [sends, issues] = await Promise.all([sendsOnKeys(input, registry, keys), issuesOnKeys(input.organizationId, input.brandId, keys)]);
  return matchUp(sends, issues);
}

/** Stats for the issues on a page (the List's chip): issue id → its sends' totals. Only those issues' keys are read. */
export async function statsForIssues(input: Scope & { issues: { id: string; publicationCode: string; mailDate: string | null }[] }): Promise<Map<string, IssueSendStats>> {
  const matched = await matchIssues(input);
  const shown = new Set(input.issues.map((i) => i.id));
  return new Map([...matched.byIssue].filter(([id]) => shown.has(id)));
}

/** One issue's matched sends and their totals (the issue page). */
export async function issueSendStats(input: Scope & { issue: { id: string; publicationCode: string; mailDate: string | null } }): Promise<{ stats: IssueSendStats; sends: BrandSend[] } | null> {
  const matched = await matchIssues({ ...input, issues: [input.issue] });
  const mine = matched.byIssueSends.get(input.issue.id) ?? [];
  return mine.length ? { stats: sumSends(mine), sends: mine } : null;
}

/** What's Working: the brand's issues mailed between two days, matched to the sends on their keys. */
export async function matchedIssuesBetween(input: Scope & { from: string; to: string }): Promise<IssueMatches> {
  const issues = await loadIssues(input.organizationId, input.brandId, input.from, input.to);
  return matchIssues({ ...input, issues });
}

export type MatchedPage = IssueMatches & { total: number; page: number; pages: number };

/**
 * Analytics' Sends table: one page of the brand's sends between two days (paged in SQL, newest first), with the issue
 * each matched. Only that page's (publication, day) keys are read for matching, all of each key's sends and issues
 * (so the subject tie-breaker sees the whole day); `sends` is the page.
 */
export async function matchedRange(input: Scope & WithRegistry & { from: string; to: string; page?: number; pageSize?: number }): Promise<MatchedPage> {
  const registry = await registryFor(input);
  const shown = await loadBrandSends({ ...input, registry });
  const keys = [...new Map(shown.sends.filter((s) => s.pubCode).map((s) => [`${s.pubCode}|${s.day}`, { code: s.pubCode, day: s.day }])).values()];
  const [keySends, issues] = keys.length ? await Promise.all([sendsOnKeys(input, registry, keys), issuesOnKeys(input.organizationId, input.brandId, keys)]) : [[], []];
  return { ...matchUp(keySends, issues), sends: shown.sends, total: shown.total, page: shown.page, pages: shown.pages };
}
