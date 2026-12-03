/**
 * Reporting → Mailings ↔ iSpy: find the iSpy emails that are copies of a send, so a send's results show on the email
 * and Reporting shows which sends iSpy caught.
 *
 * A candidate is an iSpy email received from the day before the mail date to two days after (seed inboxes can lag),
 * tied to the send by, strongest first: the same registry list, the same publication, or the same publisher. The
 * subject breaks ties and sets the score (word overlap after merge tags and punctuation are removed). How close the
 * subject must be depends on the tie: a list needs little (it is already the right send most of the time), a
 * publisher alone needs a near-identical subject. Close-but-unsure pairs are saved as "review" for staff. Each email
 * keeps only its best send. Rejected pairs are never made again; confirmed and rejected pairs are never changed.
 */
import type { Prisma } from "@pubcommand/db";
import { reportingTx } from "../reporting/db";
import { subjectKey } from "./parse";

export type MatchMethod = "list" | "publication" | "publisher";
export const THRESHOLDS: Record<MatchMethod, { auto: number; review: number }> = {
  list: { auto: 0.6, review: 0.35 },
  publication: { auto: 0.8, review: 0.55 },
  publisher: { auto: 0.92, review: 0.75 },
};

/** Word overlap of two subject keys (0..1). A subject the sheet cut short ("…") counts as contained. */
export function subjectSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const wa = new Set(a.split(" ").filter(Boolean));
  const wb = new Set(b.split(" ").filter(Boolean));
  if (!wa.size || !wb.size) return 0;
  let shared = 0;
  for (const w of wa) if (wb.has(w)) shared += 1;
  const jaccard = shared / (wa.size + wb.size - shared);
  // The sheet cuts long subjects; the email can carry a first name in place of a merge tag.
  const contained = shared / Math.min(wa.size, wb.size);
  return Math.round(Math.max(jaccard, contained * 0.95) * 1000) / 1000;
}

export type SendRef = { id: string; mailDate: string; subjectKey: string; listId: string | null; publicationId: string | null; publisherId: string | null };
export type EmailRef = { id: string; day: string; subject: string; listId: string | null; publicationId: string | null; publisherId: string | null };
export type Pair = { sendId: string; emailId: string; method: MatchMethod; score: number; status: "auto" | "review" };

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Pure: the best send for each email, with its method, score and status. */
export function pairSends(sends: readonly SendRef[], emails: readonly EmailRef[], blocked: ReadonlySet<string> = new Set()): Pair[] {
  const best = new Map<string, Pair>();
  const rank: Record<MatchMethod, number> = { list: 3, publication: 2, publisher: 1 };
  for (const email of emails) {
    const key = subjectKey(email.subject);
    for (const send of sends) {
      if (email.day < addDays(send.mailDate, -1) || email.day > addDays(send.mailDate, 2)) continue;
      if (blocked.has(`${send.id}|${email.id}`)) continue;
      const method: MatchMethod | null =
        send.listId && email.listId === send.listId ? "list" : send.publicationId && email.publicationId === send.publicationId ? "publication" : send.publisherId && email.publisherId === send.publisherId ? "publisher" : null;
      if (!method) continue;
      const score = subjectSimilarity(send.subjectKey, key);
      const limits = THRESHOLDS[method];
      if (score < limits.review) continue;
      const pair: Pair = { sendId: send.id, emailId: email.id, method, score, status: score >= limits.auto ? "auto" : "review" };
      const current = best.get(email.id);
      const better =
        !current ||
        (pair.status === "auto" && current.status !== "auto") ||
        (pair.status === current.status && (pair.score > current.score || (pair.score === current.score && rank[pair.method] > rank[current.method])));
      if (better) best.set(email.id, pair);
    }
  }
  return [...best.values()];
}

type MatchCounts = { sends: number; emails: number; auto: number; review: number };

/**
 * Match sends mailed on or after `since` (YYYY-MM-DD). Saves new pairs and refreshes auto/review ones. Long ranges
 * (Link lists again) run 14 days at a time, each in its own transaction, so no one pass compares months of mail.
 */
export async function matchMailingsToIspy(options: { since: string; until?: string }): Promise<MatchCounts> {
  const bounds = await reportingTx((tx) => tx.mailingSend.aggregate({ where: { mailDate: { gte: new Date(`${options.since}T00:00:00Z`), ...(options.until ? { lte: new Date(`${options.until}T00:00:00Z`) } : {}) } }, _min: { mailDate: true }, _max: { mailDate: true } }));
  if (!bounds._min.mailDate || !bounds._max.mailDate) return { sends: 0, emails: 0, auto: 0, review: 0 };
  const last = bounds._max.mailDate.toISOString().slice(0, 10);
  const total: MatchCounts = { sends: 0, emails: 0, auto: 0, review: 0 };
  for (let start = bounds._min.mailDate.toISOString().slice(0, 10); start <= last; start = addDays(start, 14)) {
    const end = addDays(start, 13) < last ? addDays(start, 13) : last;
    const part = await matchWindow(start, end);
    for (const key of Object.keys(total) as (keyof MatchCounts)[]) total[key] += part[key];
  }
  return total;
}

async function matchWindow(since: string, until: string): Promise<MatchCounts> {
  return reportingTx(async (tx: Prisma.TransactionClient) => {
    const options = { since };
    const sendRows = await tx.mailingSend.findMany({
      where: { mailDate: { gte: new Date(`${options.since}T00:00:00Z`), lte: new Date(`${until}T00:00:00Z`) }, OR: [{ listId: { not: null } }, { publicationId: { not: null } }, { publisherId: { not: null } }] },
      select: { id: true, mailDate: true, subjectKey: true, listId: true, publicationId: true, publisherId: true },
    });
    if (!sendRows.length) return { sends: 0, emails: 0, auto: 0, review: 0 };
    const sends: SendRef[] = sendRows.map((s) => ({ ...s, mailDate: s.mailDate.toISOString().slice(0, 10) }));
    const dates = sends.map((s) => s.mailDate).sort();
    // A day wider than the -1 / +2 day rule on each side: the offset below is EST, and EDT days start an hour earlier.
    const from = new Date(`${addDays(dates[0]!, -2)}T00:00:00-05:00`);
    const to = new Date(`${addDays(dates.at(-1)!, 3)}T00:00:00-05:00`);
    const publisherIds = [...new Set(sends.map((s) => s.publisherId).filter((x): x is string => Boolean(x)))];
    const publicationIds = [...new Set(sends.map((s) => s.publicationId).filter((x): x is string => Boolean(x)))];
    const listIds = [...new Set(sends.map((s) => s.listId).filter((x): x is string => Boolean(x)))];
    const emailRows = await tx.ispyEmail.findMany({
      where: { receivedAt: { gte: from, lt: to }, OR: [{ listId: { in: listIds } }, { publicationId: { in: publicationIds } }, { publisherId: { in: publisherIds } }] },
      select: { id: true, receivedAt: true, subject: true, listId: true, publicationId: true, publisherId: true },
    });
    const nyDay = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(d);
    const emails: EmailRef[] = emailRows.map((e) => ({ id: e.id, day: nyDay(e.receivedAt), subject: e.subject, listId: e.listId, publicationId: e.publicationId, publisherId: e.publisherId }));
    const existing = await tx.mailingIspyMatch.findMany({
      where: { OR: [{ sendId: { in: sends.map((s) => s.id) } }, { ispyEmailId: { in: emails.map((e) => e.id) } }] },
      select: { id: true, sendId: true, ispyEmailId: true, status: true },
    });
    // Staff decisions stand: a rejected pair is never made again, and an email a person confirmed is not re-matched.
    const blocked = new Set(existing.filter((m) => m.status === "rejected").map((m) => `${m.sendId}|${m.ispyEmailId}`));
    const confirmedEmails = new Set(existing.filter((m) => m.status === "confirmed").map((m) => m.ispyEmailId));
    const pairs = pairSends(sends, emails.filter((e) => !confirmedEmails.has(e.id)), blocked);
    const keep = new Set(pairs.map((p) => `${p.sendId}|${p.emailId}`));
    // An automatic pair the new pass no longer picks is removed: its send was looked at again, or its email now has
    // another send. A pair whose send is outside this pass (an older send) and whose email kept no new send stays.
    // Staff decisions always stay.
    const sendIds = new Set(sends.map((s) => s.id));
    const pairedEmails = new Set(pairs.map((p) => p.emailId));
    const stale = existing.filter((m) => (m.status === "auto" || m.status === "review") && !keep.has(`${m.sendId}|${m.ispyEmailId}`) && (sendIds.has(m.sendId) || pairedEmails.has(m.ispyEmailId)));
    if (stale.length) await tx.mailingIspyMatch.deleteMany({ where: { id: { in: stale.map((m) => m.id) } } });
    for (const pair of pairs) {
      await tx.mailingIspyMatch.upsert({
        where: { sendId_ispyEmailId: { sendId: pair.sendId, ispyEmailId: pair.emailId } },
        create: { sendId: pair.sendId, ispyEmailId: pair.emailId, method: pair.method, score: pair.score, status: pair.status },
        update: { method: pair.method, score: pair.score, status: pair.status },
      });
    }
    return { sends: sends.length, emails: emails.length, auto: pairs.filter((p) => p.status === "auto").length, review: pairs.filter((p) => p.status === "review").length };
  });
}
