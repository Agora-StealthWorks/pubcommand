/**
 * One send for its page (Reporting → Mailings → a send) and for the "Send results" card on a matched iSpy email:
 * its numbers, offer lines, matched iSpy emails, and its list's benchmark (the 30 days before the send, weighted).
 */
import { platformTx } from "@pubcommand/db";
import type { MarketKey } from "../reporting/view-options";
import { displaySubject } from "./parse";
import { MAILS, offersOfSends, type MailOffer } from "./queries";

export type Benchmark = { sends: number; openRate: number | null; clickRate: number | null; rpmCents: number | null };
export type SendMatch = { id: string; emailId: string; subject: string; receivedAt: Date; fromAddress: string; method: string; score: number; status: string };
export type SendDetail = {
  id: string;
  mailDate: string;
  subject: string;
  listCode: string;
  listName: string;
  listId: string | null;
  pubCode: string;
  pubName: string;
  sender: string;
  market: "financial" | "health";
  campaignType: string;
  listType: string;
  elistRaw: string;
  linked: boolean;
  mailed: number;
  opens: number;
  clicks: number;
  revenueCents: number;
  offers: MailOffer[];
  matches: SendMatch[];
  benchmark: Benchmark;
};

type Raw = {
  id: string;
  mail_date: Date;
  subject: string;
  list_code: string;
  list_name: string;
  list_id: string | null;
  pub_code: string;
  pub_name: string;
  sender: string;
  market: "financial" | "health";
  campaign_type: string;
  list_type: string;
  elist_raw: string;
  link_status: string;
  mailed: number;
  opens: number;
  clicks: number;
  revenue_cents: bigint;
};

/** A list's weighted rates over the 30 days before a day (the send itself left out). By registry list, else list code. */
export async function listBenchmark(input: { sendId: string; mailDate: string; listId: string | null; listCode: string }): Promise<Benchmark> {
  const [row] = await platformTx((tx) =>
    tx.$queryRawUnsafe<{ sends: bigint; mailed: bigint | null; opens: bigint | null; clicks: bigint | null; revenue: bigint | null }[]>(
      `SELECT COUNT(*)::bigint AS sends, SUM(mailed)::bigint AS mailed, SUM(opens)::bigint AS opens, SUM(clicks)::bigint AS clicks, SUM(revenue_cents)::bigint AS revenue
       FROM mailing_sends
       WHERE id <> $1::uuid AND mail_date BETWEEN $2::date - 30 AND $2::date
         AND (CASE WHEN $3::uuid IS NOT NULL THEN list_id = $3::uuid ELSE list_code = $4 END)`,
      input.sendId,
      input.mailDate,
      input.listId,
      input.listCode,
    ),
  );
  const mailed = Number(row?.mailed ?? 0);
  return {
    sends: Number(row?.sends ?? 0),
    openRate: mailed ? Number(row?.opens ?? 0) / mailed : null,
    clickRate: mailed ? Number(row?.clicks ?? 0) / mailed : null,
    rpmCents: mailed ? Math.round((Number(row?.revenue ?? 0) / mailed) * 1000) : null,
  };
}

async function loadSends(where: string, value: string, market: MarketKey): Promise<SendDetail[]> {
  const rows = await platformTx((tx) =>
    tx.$queryRawUnsafe<Raw[]>(
      `SELECT mails.id::text AS id, mails.mail_date, mails.subject, mails.list_code, mails.list_name, mails.list_id::text AS list_id, mails.pub_code, mails.pub_name,
              mails.sender, mails.market, mails.campaign_type, mails.list_type, mails.elist_raw, mails.link_status, mails.mailed, mails.opens, mails.clicks, mails.revenue_cents
       FROM ${MAILS} WHERE ${where} AND ($2 = 'all' OR mails.market = $2) ORDER BY mails.mail_date DESC LIMIT 20`,
      value,
      market,
    ),
  );
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const [offers, matches] = await Promise.all([
    offersOfSends(ids),
    platformTx((tx) =>
      tx.mailingIspyMatch.findMany({
        where: { sendId: { in: ids }, status: { not: "rejected" } },
        orderBy: [{ score: "desc" }, { createdAt: "asc" }],
        select: { id: true, sendId: true, method: true, score: true, status: true, email: { select: { id: true, subject: true, receivedAt: true, fromAddress: true } } },
      }),
    ),
  ]);
  return Promise.all(
    rows.map(async (r) => {
      const mailDate = r.mail_date.toISOString().slice(0, 10);
      return {
        id: r.id,
        mailDate,
        subject: displaySubject(r.subject),
        listCode: r.list_code,
        listName: r.list_name,
        listId: r.list_id,
        pubCode: r.pub_code,
        pubName: r.pub_name,
        sender: r.sender,
        market: r.market,
        campaignType: r.campaign_type,
        listType: r.list_type,
        elistRaw: r.elist_raw,
        linked: r.link_status === "linked",
        mailed: r.mailed,
        opens: r.opens,
        clicks: r.clicks,
        revenueCents: Number(r.revenue_cents),
        offers: offers.filter((o) => o.sendId === r.id),
        matches: matches
          .filter((m) => m.sendId === r.id)
          .map((m) => ({ id: m.id, emailId: m.email.id, subject: m.email.subject, receivedAt: m.email.receivedAt, fromAddress: m.email.fromAddress, method: m.method, score: m.score, status: m.status })),
        benchmark: await listBenchmark({ sendId: r.id, mailDate, listId: r.list_id, listCode: r.list_code }),
      };
    }),
  );
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A send, if the viewer's market can see it (the console passes "all"). */
export async function loadSend(id: string, market: MarketKey): Promise<SendDetail | null> {
  if (!UUID.test(id)) return null;
  const [send] = await loadSends(`mails.id = $1::uuid`, id, market);
  return send ?? null;
}

/** The sends an iSpy email is a copy of (normally one), if the viewer's market can see them. Review matches included, marked. */
export async function sendsForEmail(emailId: string, market: MarketKey): Promise<SendDetail[]> {
  if (!UUID.test(emailId)) return [];
  return loadSends(`mails.id IN (SELECT send_id FROM mailing_ispy_matches WHERE ispy_email_id = $1::uuid AND status <> 'rejected')`, emailId, market);
}
