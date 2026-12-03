/**
 * Job `mailings.teach` (Mondays): writes the Master Brain's "Send results" notes from Agora's mailing data, and marks
 * iSpy copies whose matched sends just became final so their notes are rewritten with the results. No AI.
 */
import { platformTx, type Prisma } from "@pubcommand/db";
import { frameNote } from "../../../../../modules/knowledge/industry-lens";
import { withNicheFrontmatter, type NoteNiche } from "../../../../../modules/knowledge/main-brain";
import { mainBrain } from "../main-brain/db";
import { uniqueMainSlug } from "../main-brain/learn";
import { recordNoteKey } from "../publications/brain-notes";
import { nyDate } from "../reporting/fields";
import { promosForCreativeCodes } from "../reporting/promo-links";
import { MAILS, offersOfSends } from "./queries";
import {
  benchmarksKey,
  benchmarksNote,
  publicationKey,
  listNote,
  publicationNote,
  quietNote,
  teachWindows,
  TEACH_SOURCE,
  type NoteDraft,
  type TeachList,
  type TeachPublication,
  type TeachSend,
} from "./teach-notes";

export type NoteWrite = "created" | "updated" | "unchanged" | "kept";

/** Write one keyed Master Brain note. A note staff edited or deleted is kept as it is. */
export async function upsertTeachNote(input: NoteDraft): Promise<NoteWrite> {
  // As every Master Brain writer: the niche in the note's own frontmatter, and the industry lens applied before comparing.
  const framed = frameNote({ title: input.title, body: input.body, folder: input.folder });
  const draft = { ...input, title: framed.title, folder: framed.folder ?? input.folder, body: withNicheFrontmatter(framed.body, input.niche as NoteNiche) };
  return mainBrain(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${draft.key}))`;
    const existing = await tx.mainBrainNote.findUnique({ where: { key: draft.key }, select: { id: true, title: true, body: true, folder: true, niche: true, editedAt: true, deletedAt: true } });
    const meta = draft.meta as Prisma.InputJsonValue;
    if (existing) {
      if (existing.editedAt || existing.deletedAt) return "kept";
      if (existing.title === draft.title && existing.body === draft.body && existing.folder === draft.folder && existing.niche === draft.niche) return "unchanged";
      await tx.mainBrainNote.update({ where: { id: existing.id }, data: { title: draft.title, body: draft.body, folder: draft.folder, niche: draft.niche, originMeta: meta, originSourceRef: draft.key, learnedAt: new Date() } });
      return "updated";
    }
    await tx.mainBrainNote.create({
      data: { key: draft.key, title: draft.title, slug: await uniqueMainSlug(tx, draft.title), body: draft.body, folder: draft.folder, niche: draft.niche, origin: "IMPORTED", source: TEACH_SOURCE, originSourceRef: draft.key, originMeta: meta, learnedAt: new Date() },
    });
    return "created";
  });
}

type RawSend = { id: string; mail_date: Date; subject: string; list_id: string | null; publication_id: string | null; sender: string; market: "financial" | "health"; campaign_type: string; list_type: string; mailed: number; opens: number; clicks: number; revenue_cents: bigint };

/** A list's or publication's niche: the market of its sends (Reporting → Mailings' rule), Health only if most are Health. */
const nicheOfSends = (sends: readonly TeachSend[]): "finance" | "health" => (sends.filter((s) => s.market === "health").length * 2 > sends.length ? "health" : "finance");

export type TeachSummary = { window: { start: string; end: string }; sends: number; notes: Record<NoteWrite, number>; copiesMarked: number };

export async function runMailingsTeach(options: { now?: Date; allFinalCopies?: boolean; quietOthers?: boolean } = {}): Promise<TeachSummary> {
  const today = nyDate(options.now ?? new Date());
  const w = teachWindows(today);
  const raw = await platformTx((tx) =>
    tx.$queryRawUnsafe<RawSend[]>(
      `SELECT mails.id::text AS id, mails.mail_date, mails.subject, mails.list_id::text AS list_id, mails.publication_id::text AS publication_id, mails.sender, mails.market,
              mails.campaign_type, mails.list_type, mails.mailed, mails.opens, mails.clicks, mails.revenue_cents
       FROM ${MAILS} WHERE mails.mail_date BETWEEN $1::date AND $2::date`,
      w.priorStart,
      w.end,
    ),
  );
  const sends: TeachSend[] = raw.map((r) => ({
    id: r.id,
    mailDate: r.mail_date.toISOString().slice(0, 10),
    subject: r.subject,
    listId: r.list_id,
    publicationId: r.publication_id,
    sender: r.sender,
    market: r.market,
    campaignType: r.campaign_type,
    listType: r.list_type,
    mailed: r.mailed,
    opens: r.opens,
    clicks: r.clicks,
    revenueCents: Number(r.revenue_cents),
  }));
  const current = sends.filter((s) => s.mailDate >= w.start);
  const offers = await offersOfSends(current.map((s) => s.id));
  const promos = await promosForCreativeCodes([...new Set(offers.map((o) => o.codeKey))], { organizationId: null });
  const promoTitles = new Map([...promos].map(([key, link]) => [key, link.title]));

  const listIds = [...new Set(current.map((s) => s.listId).filter((x): x is string => Boolean(x)))];
  const pubIds = [...new Set(current.map((s) => s.publicationId).filter((x): x is string => Boolean(x)))];
  const [listRows, pubRows] = await platformTx((tx) =>
    Promise.all([
      tx.ispyList.findMany({
        where: { id: { in: listIds }, deletedAt: null },
        select: { id: true, name: true, publicationId: true, publication: { select: { name: true, code: true } }, publisher: { select: { name: true, feed: true, feeds: true, type: true } } },
      }),
      tx.ispyPublication.findMany({ where: { id: { in: pubIds }, deletedAt: null }, select: { id: true, name: true, code: true, publisher: { select: { name: true, feed: true, feeds: true, type: true } } } }),
    ]),
  );
  const recordNotes = await mainBrain((tx) =>
    tx.mainBrainNote.findMany({ where: { key: { in: pubIds.map((id) => recordNoteKey("publication", id)) }, deletedAt: null }, select: { key: true, title: true } }),
  );
  const recordTitle = new Map(recordNotes.map((n) => [n.key, n.title]));
  const lists: TeachList[] = listRows.map((l) => ({
    id: l.id,
    name: l.name,
    publicationId: l.publicationId,
    publicationName: l.publication?.name ?? "",
    pubCode: l.publication?.code ?? "",
    publisherName: l.publisher?.name ?? "Unknown",
    niche: nicheOfSends(current.filter((s) => s.listId === l.id)),
  }));
  const pubs: TeachPublication[] = pubRows.map((p) => ({ id: p.id, name: p.name, code: p.code ?? "", publisherName: p.publisher?.name ?? "Unknown", niche: nicheOfSends(current.filter((s) => s.publicationId === p.id)), recordNoteTitle: recordTitle.get(recordNoteKey("publication", p.id)) ?? null }));

  const drafts: NoteDraft[] = [];
  for (const pub of pubs) {
    const note = publicationNote(pub, lists, sends, w);
    if (note) drafts.push(note);
  }
  // A list note links its publication note by title: a note staff edited keeps its own title, so link to that.
  const keptTitles = new Map(
    (await mainBrain((tx) => tx.mainBrainNote.findMany({ where: { key: { in: drafts.map((d) => d.key) }, OR: [{ editedAt: { not: null } }, { deletedAt: { not: null } }] }, select: { key: true, title: true, deletedAt: true } }))).map((n) => [n.key, n.deletedAt ? null : n.title]),
  );
  const pubNoteTitle = new Map(drafts.map((d) => [d.key, keptTitles.has(d.key) ? keptTitles.get(d.key)! : frameNote({ title: d.title, body: "", folder: null }).title]));
  for (const list of lists) {
    const note = listNote(list, sends, offers, promoTitles, w, list.publicationId ? (pubNoteTitle.get(publicationKey(list.publicationId)) ?? null) : null);
    if (note) drafts.push(note);
  }
  for (const market of ["financial", "health"] as const) {
    const note = benchmarksNote(market, sends, w);
    if (note) drafts.push(note);
  }
  // Notes from earlier weeks that have no sends now say so, rather than keep old numbers as if current.
  const written = new Set(drafts.map((d) => d.key));
  const earlier = await mainBrain((tx) => tx.mainBrainNote.findMany({ where: { source: TEACH_SOURCE, deletedAt: null, editedAt: null }, select: { key: true, title: true, folder: true, niche: true } }));
  for (const note of options.quietOthers === false ? [] : earlier) if (!written.has(note.key) && note.key !== benchmarksKey("financial") && note.key !== benchmarksKey("health")) drafts.push(quietNote(note, w));

  const notes: Record<NoteWrite, number> = { created: 0, updated: 0, unchanged: 0, kept: 0 };
  for (const draft of drafts) notes[await upsertTeachNote(draft)] += 1;
  const copiesMarked = await markFinalCopies(today, { all: options.allFinalCopies });
  return { window: { start: w.start, end: w.end }, sends: current.length, notes, copiesMarked };
}

/** Sends are final 7 days after their mail date: rewrite the notes of iSpy copies matched to sends that became final in the last three weeks. */
export async function markFinalCopies(today: string, options: { all?: boolean } = {}): Promise<number> {
  // Three weeks back, not one: a Monday run that failed is caught up the next week (the rewrite is idempotent). The
  // first run takes every final send, so copies matched before the Brain learned from mailings get their results too.
  const from = options.all ? "2000-01-01" : nyDate(new Date(`${today}T12:00:00Z`), -27);
  const to = nyDate(new Date(`${today}T12:00:00Z`), -7);
  return platformTx((tx) =>
    tx.$executeRawUnsafe(
      `UPDATE ispy_copies SET brain_synced_at = NULL
       WHERE id IN (SELECT e.copy_id FROM mailing_ispy_matches m JOIN mailing_sends s ON s.id = m.send_id JOIN ispy_emails e ON e.id = m.ispy_email_id
                    WHERE m.status IN ('auto', 'confirmed') AND s.mail_date BETWEEN $1::date AND $2::date AND e.copy_id IS NOT NULL)`,
      from,
      to,
    ),
  );
}

/** After the first mailing read: write the notes at once if the Brain has none yet (the Monday job keeps them current). */
export async function ensureMailingsNotes(): Promise<TeachSummary | null> {
  const any = await mainBrain((tx) => tx.mainBrainNote.findFirst({ where: { source: TEACH_SOURCE }, select: { id: true } }));
  return any ? null : runMailingsTeach({ allFinalCopies: true });
}
