/**
 * Send stats: match the Reporting app's mailing sends (`mailing_sends`, Agora's daily mailing sheet) to Calendar
 * issues. Pure: the server code loads the sends and issues (apps/web/src/features/calendar/send-stats.ts).
 *
 * Match key: mail date + publication. A send's publication is its Publications registry publication, which stands
 * for the issue's publication code through the registry link (or the same pub code). The subject line only breaks
 * ties between issues of the same publication on the same day. An issue can have several sends (the same issue mailed
 * to more than one list); its stats are their sum, with rates worked out from the counts.
 */

const normSubject = (s: string) =>
  s
    .replace(/\{\{[^}]*\}\}/g, " ")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** 2 = same subject, 1 = one contains the other, 0 = no useful overlap. */
export function subjectScore(subject: string, candidates: string[]): number {
  const a = normSubject(subject);
  if (!a) return 0;
  let best = 0;
  for (const candidate of candidates) {
    const b = normSubject(candidate);
    if (!b) continue;
    if (a === b) return 2;
    if (a.includes(b) || b.includes(a)) best = 1;
  }
  return best;
}

export type MatchableIssue = { id: string; publicationCode: string; mailDate: string | null; title: string; subjectLines: string[] };

/** One Reporting send, already given the Calendar publication code its registry publication stands for. */
export type MailingSendRow = {
  id: string;
  day: string;
  /** The Calendar publication code (upper case) of the send's registry publication. */
  pubCode: string;
  subject: string;
  listCode: string;
  campaignType: string;
  mailed: number;
  opens: number;
  clicks: number;
  revenueCents: number;
};

export type SendMatch = { sendId: string; issueId: string; subjectScore: number };

/**
 * Each send goes to the best issue of its publication on its mail date: the best subject match, else the first issue
 * (issues sorted by title, then id, so the pick is stable). A send with no issue that day stays unmatched.
 */
export function matchSendsToIssues(sends: MailingSendRow[], issues: MatchableIssue[]): { matches: SendMatch[]; unmatched: string[] } {
  const index = new Map<string, MatchableIssue[]>();
  const sorted = [...issues].sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
  for (const issue of sorted) {
    if (!issue.mailDate) continue;
    const key = `${issue.publicationCode.toUpperCase()}|${issue.mailDate}`;
    index.set(key, [...(index.get(key) ?? []), issue]);
  }
  const matches: SendMatch[] = [];
  const unmatched: string[] = [];
  for (const send of sends) {
    const found = index.get(`${send.pubCode.toUpperCase()}|${send.day}`);
    if (!found?.length) {
      unmatched.push(send.id);
      continue;
    }
    let pick = found[0]!;
    let score = subjectScore(send.subject, [...pick.subjectLines, pick.title]);
    for (const candidate of found.slice(1)) {
      const s = subjectScore(send.subject, [...candidate.subjectLines, candidate.title]);
      if (s > score) {
        pick = candidate;
        score = s;
      }
    }
    matches.push({ sendId: send.id, issueId: pick.id, subjectScore: score });
  }
  return { matches, unmatched };
}

/** An issue's stats: the sum of its sends, rates from the counts (never an average of percentages). */
export type IssueSendStats = {
  sends: number;
  mailed: number;
  opens: number;
  clicks: number;
  revenueCents: number;
  openRate: number | null;
  clickRate: number | null;
  clickToOpen: number | null;
  /** Revenue per 1,000 mailed, in cents. */
  rpmCents: number | null;
};

export function sumSends(sends: Pick<MailingSendRow, "mailed" | "opens" | "clicks" | "revenueCents">[]): IssueSendStats {
  const t = sends.reduce((a, s) => ({ mailed: a.mailed + s.mailed, opens: a.opens + s.opens, clicks: a.clicks + s.clicks, revenueCents: a.revenueCents + s.revenueCents }), { mailed: 0, opens: 0, clicks: 0, revenueCents: 0 });
  return {
    sends: sends.length,
    ...t,
    openRate: t.mailed ? t.opens / t.mailed : null,
    clickRate: t.mailed ? t.clicks / t.mailed : null,
    clickToOpen: t.opens ? t.clicks / t.opens : null,
    rpmCents: t.mailed ? Math.round((t.revenueCents / t.mailed) * 1000) : null,
  };
}

/** Group matched sends by issue. */
export function sendsByIssue(sends: MailingSendRow[], matches: SendMatch[]): Map<string, MailingSendRow[]> {
  const byId = new Map(sends.map((s) => [s.id, s]));
  const out = new Map<string, MailingSendRow[]>();
  for (const m of matches) {
    const send = byId.get(m.sendId);
    if (send) out.set(m.issueId, [...(out.get(m.issueId) ?? []), send]);
  }
  return out;
}
