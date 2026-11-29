import { ispyDb } from "./db";

/**
 * iSpy on a publication's Wiki page: one "Inbox" box. It lists the publication's own signup
 * addresses (its MachineMail inboxes: the publication's and its lists'), then its latest emails
 * of every type, each labelled with its type (Editorial, Promo, Internal lift…). It reads the
 * iSpy publications and lists linked to this Publication Setup record. Never providers or headers.
 */
export type WikiIspyEmail = { id: string; subject: string; receivedAt: Date; emailType: string; listName: string | null };
export type WikiIspy = {
  /** The iSpy publication, for "See all in iSpy". */
  publicationId: string | null;
  inboxes: { label: string; address: string; status: string; lastMessageAt: Date | null }[];
  emails: WikiIspyEmail[];
};

const EMAIL_SELECT = { id: true, subject: true, receivedAt: true, emailType: true, list: { select: { name: true } } } as const;

export async function wikiIspy(calendarPublicationId: string, take = 10): Promise<WikiIspy | null> {
  return ispyDb(async (tx) => {
    const pubs = await tx.ispyPublication.findMany({ where: { linkedCalendarPublicationId: calendarPublicationId, deletedAt: null }, select: { id: true } });
    const pubIds = pubs.map((p) => p.id);
    const lists = await tx.ispyList.findMany({
      where: { deletedAt: null, OR: [{ linkedCalendarPublicationId: calendarPublicationId }, ...(pubIds.length ? [{ publicationId: { in: pubIds } }] : [])] },
      select: { id: true, name: true },
    });
    const listIds = lists.map((l) => l.id);
    if (!pubIds.length && !listIds.length) return null;
    // Its own (MachineMail) inboxes: the publication inbox and its lists' inboxes.
    const inboxes = await tx.ispyInbox.findMany({
      where: { provider: "MACHINEMAIL", status: { not: "RETIRED" }, OR: [...(pubIds.length ? [{ publicationId: { in: pubIds }, level: "PUBLICATION" }] : []), ...(listIds.length ? [{ listId: { in: listIds } }] : [])] },
      orderBy: { createdAt: "asc" },
      select: { id: true, address: true, status: true, lastMessageAt: true, listId: true },
    });
    // Its latest mail, whatever the type and wherever it arrived.
    const mine = [...(pubIds.length ? [{ publicationId: { in: pubIds } }] : []), ...(listIds.length ? [{ listId: { in: listIds } }] : []), ...(inboxes.length ? [{ receivedInboxId: { in: inboxes.map((i) => i.id) } }] : [])];
    const emails = await tx.ispyEmail.findMany({ where: { OR: mine }, orderBy: { receivedAt: "desc" }, take, select: EMAIL_SELECT });
    const listName = new Map(lists.map((l) => [l.id, l.name]));
    return {
      publicationId: pubIds[0] ?? null,
      inboxes: inboxes.map((i) => ({ label: i.listId ? `${listName.get(i.listId) ?? "List"} inbox` : "Publication inbox", address: i.address, status: i.status, lastMessageAt: i.lastMessageAt })),
      emails: emails.map((e) => ({ id: e.id, subject: e.subject, receivedAt: e.receivedAt, emailType: e.emailType, listName: e.list?.name ?? null })),
    };
  });
}
