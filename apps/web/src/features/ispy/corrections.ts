import { allHabits, correctionsNote, normalizeCopy, type TypeCorrection } from "../../../../../modules/ispy/index";
import { withNicheFrontmatter } from "../../../../../modules/knowledge/main-brain";
import { mainBrain } from "../main-brain/db";
import { uniqueMainSlug } from "../main-brain/learn";
import { ispyDb, type IspyTx } from "./db";

/**
 * Staff type fixes, and what iSpy learns from them (modules/ispy/corrections.ts):
 * examples for the AI call on new copies, habits per sender and list, and one Master
 * Brain note per feed so the Brain and agents know the rules too.
 */
const LEARN_FROM = 500;

export async function loadCorrections(feed: string, tx?: IspyTx): Promise<TypeCorrection[]> {
  const read = (t: IspyTx) =>
    t.ispyTypeCorrection.findMany({
      where: { feed },
      orderBy: { createdAt: "desc" },
      take: LEARN_FROM,
      select: { fromAddress: true, listId: true, subject: true, excerpt: true, wasType: true, correctType: true, note: true, createdAt: true },
    });
  return tx ? read(tx) : ispyDb(read);
}

/** Keep a staff fix. Returns the copy's feed and first sender, for re-learning. */
export async function recordTypeFix(input: { copyId: string; emailId?: string | null; wasType: string; correctType: string; note: string | null; staffId: string }): Promise<{ feed: string; fromAddress: string } | null> {
  return ispyDb(async (tx) => {
    const copy = await tx.ispyCopy.findUnique({ where: { id: input.copyId }, select: { feed: true, normalized: true } });
    if (!copy) return null;
    const email = input.emailId
      ? await tx.ispyEmail.findUnique({ where: { id: input.emailId }, select: { id: true, publisherId: true, listId: true, fromAddress: true, subject: true, textBody: true } })
      : await tx.ispyEmail.findFirst({ where: { copyId: input.copyId }, orderBy: { receivedAt: "asc" }, select: { id: true, publisherId: true, listId: true, fromAddress: true, subject: true, textBody: true } });
    if (!email) return null;
    const excerpt = (copy.normalized || normalizeCopy(email.textBody)).slice(0, 600);
    await tx.ispyTypeCorrection.create({
      data: {
        feed: copy.feed,
        copyId: input.copyId,
        emailId: email.id,
        publisherId: email.publisherId,
        listId: email.listId,
        fromAddress: email.fromAddress.toLowerCase(),
        subject: email.subject.slice(0, 500),
        excerpt,
        wasType: input.wasType,
        correctType: input.correctType,
        note: input.note?.slice(0, 1000) || null,
        correctedById: input.staffId,
      },
    });
    return { feed: copy.feed, fromAddress: email.fromAddress.toLowerCase() };
  });
}

/** Copies from this sender that iSpy typed itself (not set by staff), newest first. */
export async function senderCopyIds(fromAddress: string, exceptCopyId: string, take = 100): Promise<string[]> {
  const rows = await ispyDb((tx) =>
    tx.ispyCopy.findMany({
      where: { typeOverridden: false, mergedIntoId: null, id: { not: exceptCopyId }, emails: { some: { fromAddress: { equals: fromAddress, mode: "insensitive" } } } },
      orderBy: { lastSeenAt: "desc" },
      take,
      select: { id: true },
    }),
  );
  return rows.map((r) => r.id);
}

/** The feed's "how staff correct email types" note in the Master Brain. */
export async function syncCorrectionsNote(feed: string): Promise<void> {
  const corrections = await loadCorrections(feed);
  if (!corrections.length) return;
  const listIds = [...new Set(corrections.map((c) => c.listId).filter((x): x is string => !!x))];
  const lists = listIds.length ? await ispyDb((tx) => tx.ispyList.findMany({ where: { id: { in: listIds } }, select: { id: true, name: true } })) : [];
  const feedLabel = feed === "HEALTH" ? "Health" : "FinPub";
  const note = correctionsNote(feedLabel, corrections, allHabits(corrections, new Map(lists.map((l) => [l.id, l.name]))));
  const niche = feed === "HEALTH" ? "health" : "finance";
  const key = `ispy:type-corrections:${feed}`;
  const body = withNicheFrontmatter(note.body, niche);
  await mainBrain(async (tx) => {
    const existing = await tx.mainBrainNote.findUnique({ where: { key }, select: { id: true, editedAt: true, deletedAt: true, body: true } });
    if (existing?.deletedAt || existing?.editedAt) return;
    if (existing) {
      if (existing.body !== body) await tx.mainBrainNote.update({ where: { id: existing.id }, data: { title: note.title, body, learnedAt: new Date() } });
      return;
    }
    await tx.mainBrainNote.create({ data: { key, title: note.title, slug: await uniqueMainSlug(tx, note.title), body, folder: `iSpy/${feedLabel}`, origin: "LEARNED", niche, source: "ispy", originSourceRef: key, learnedAt: new Date() } });
  });
}
