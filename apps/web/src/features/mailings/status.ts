import { platformTx } from "@pubcommand/db";

export type UnlinkedList = { listCode: string; elist: string; sender: string; sends: number; lastDate: string; status: string };
export type MailingsStatus = { sends: number; linked: number; matched: number; review: number; firstDate: string | null; lastDate: string | null; unlinked: UnlinkedList[] };

/**
 * For Reporting → Sources: how many sends are saved, linked to a registry list or publication, and caught by iSpy, and
 * the list codes not in the registry yet (most sends first). Worked out when the page opens, like Pub Size's
 * "Not in the registry": nothing is stored about them.
 */
export async function mailingsStatus(): Promise<MailingsStatus> {
  return platformTx(async (tx) => {
    const [totals] = await tx.$queryRaw<{ sends: bigint; linked: bigint; first: Date | null; last: Date | null }[]>`
      SELECT COUNT(*) AS sends, COUNT(*) FILTER (WHERE link_status = 'linked') AS linked, MIN(mail_date) AS first, MAX(mail_date) AS last
      FROM mailing_sends`;
    const [matches] = await tx.$queryRaw<{ matched: bigint; review: bigint }[]>`
      SELECT COUNT(DISTINCT send_id) FILTER (WHERE status IN ('auto', 'confirmed')) AS matched,
             COUNT(*) FILTER (WHERE status = 'review') AS review
      FROM mailing_ispy_matches`;
    const unlinked = await tx.$queryRaw<{ list_code: string; elist: string; sender: string; sends: bigint; last: Date; status: string }[]>`
      SELECT list_code, MAX(elist_raw) AS elist, MAX(affiliate_raw) AS sender, COUNT(*) AS sends, MAX(mail_date) AS last, MAX(link_status) AS status
      FROM mailing_sends WHERE link_status <> 'linked'
      GROUP BY list_code ORDER BY COUNT(*) DESC, list_code LIMIT 200`;
    const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
    return {
      sends: Number(totals?.sends ?? 0),
      linked: Number(totals?.linked ?? 0),
      matched: Number(matches?.matched ?? 0),
      review: Number(matches?.review ?? 0),
      firstDate: day(totals?.first ?? null),
      lastDate: day(totals?.last ?? null),
      unlinked: unlinked.map((u) => ({ listCode: u.list_code, elist: u.elist, sender: u.sender, sends: Number(u.sends), lastDate: day(u.last)!, status: u.status })),
    };
  });
}
