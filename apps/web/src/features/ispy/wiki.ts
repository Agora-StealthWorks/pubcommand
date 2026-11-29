import { ispyDb } from "./db";

/**
 * iSpy on a publication's Wiki page: the publication's own editorial emails, and (when it
 * has one) what arrives at its assigned iSpy inbox. It reads the iSpy publications and
 * lists linked to this Publication Setup record. The inbox box shows the publication's own
 * signup addresses (this is the organization's own publication), never providers or headers.
 */
export type WikiIspyEmail = { id: string; subject: string; receivedAt: Date; emailType: string; listName: string | null };
export type WikiIspy = {
  /** The iSpy publication, for "See all in iSpy". */
  publicationId: string | null;
  editorial: WikiIspyEmail[];
  inbox: { inboxes: { label: string; address: string; status: string; lastMessageAt: Date | null }[]; emails: WikiIspyEmail[] } | null;
};

const EMAIL_SELECT = { id: true, subject: true, receivedAt: true, emailType: true, list: { select: { name: true } } } as const;

export async function wikiIspy(calendarPublicationId: string, take = 8): Promise<WikiIspy | null> {
  return ispyDb(async (tx) => {
    const pubs = await tx.ispyPublication.findMany({ where: { linkedCalendarPublicationId: calendarPublicationId, deletedAt: null }, select: { id: true } });
    const pubIds = pubs.map((p) => p.id);
    const lists = await tx.ispyList.findMany({
      where: { deletedAt: null, OR: [{ linkedCalendarPublicationId: calendarPublicationId }, ...(pubIds.length ? [{ publicationId: { in: pubIds } }] : [])] },
      select: { id: true, name: true },
    });
    const listIds = lists.map((l) => l.id);
    if (!pubIds.length && !listIds.length) return null;
    const mine = [...(pubIds.length ? [{ publicationId: { in: pubIds } }] : []), ...(listIds.length ? [{ listId: { in: listIds } }] : [])];
    const toRow = (e: { id: string; subject: string; receivedAt: Date; emailType: string; list: { name: string } | null }): WikiIspyEmail => ({ id: e.id, subject: e.subject, receivedAt: e.receivedAt, emailType: e.emailType, listName: e.list?.name ?? null });
    const editorial = (await tx.ispyEmail.findMany({ where: { emailType: "EDITORIAL", OR: mine }, orderBy: { receivedAt: "desc" }, take, select: EMAIL_SELECT })).map(toRow);
    // Its own (MachineMail) inboxes: the publication inbox and its lists' inboxes.
    const inboxes = await tx.ispyInbox.findMany({
      where: { provider: "MACHINEMAIL", status: { not: "RETIRED" }, OR: [...(pubIds.length ? [{ publicationId: { in: pubIds }, level: "PUBLICATION" }] : []), ...(listIds.length ? [{ listId: { in: listIds } }] : [])] },
      orderBy: { createdAt: "asc" },
      select: { id: true, address: true, level: true, status: true, lastMessageAt: true, listId: true },
    });
    if (!inboxes.length) return { publicationId: pubIds[0] ?? null, editorial, inbox: null };
    const listName = new Map(lists.map((l) => [l.id, l.name]));
    const emails = (await tx.ispyEmail.findMany({ where: { receivedInboxId: { in: inboxes.map((i) => i.id) } }, orderBy: { receivedAt: "desc" }, take, select: EMAIL_SELECT })).map(toRow);
    return {
      publicationId: pubIds[0] ?? null,
      editorial,
      inbox: {
        inboxes: inboxes.map((i) => ({ label: i.listId ? `${listName.get(i.listId) ?? "List"} inbox` : "Publication inbox", address: i.address, status: i.status, lastMessageAt: i.lastMessageAt })),
        emails,
      },
    };
  });
}
