import type { Prisma } from "@pubcommand/db";
import { fingerprintCopy, sameCopy } from "../../../../../modules/ispy/index";
import { ispyDb } from "./db";
import { attachCopy, refreshCopyCounters } from "./ingest";

/**
 * One-time repair (copy matching fix, 2026-11-29): a shared "campaign" header (Feedback-ID,
 * X-SFMC-Stack, X-SES-Configuration-Set) and empty bodies grouped different emails into one
 * copy, inflating "times sent". Each copy with several sends is re-checked: a send whose body
 * does not match the copy is moved to the copy it does match, or a new one. Runs in batches on
 * the inbox poll and remembers where it got to; a no-op once done.
 */
const KEY = "copyResplit2026_11_29";

type Progress = { after: string | null; done: boolean; moved: number };

export async function resplitCopies(batch = 150): Promise<{ checked: number; moved: number; done: boolean }> {
  const row = await ispyDb((tx) => tx.ispySetting.findUnique({ where: { key: KEY } }));
  const progress: Progress = { after: null, done: false, moved: 0, ...((row?.value as Partial<Progress> | null) ?? {}) };
  if (progress.done) return { checked: 0, moved: 0, done: true };
  const copies = await ispyDb((tx) =>
    tx.ispyCopy.findMany({
      where: { mergedIntoId: null, sendCount: { gt: 1 }, ...(progress.after ? { id: { gt: progress.after } } : {}) },
      orderBy: { id: "asc" },
      take: batch,
      select: { id: true, copyHash: true, simhash: true, normalized: true },
    }),
  );
  let moved = 0;
  for (const copy of copies) {
    moved += await ispyDb(async (tx) => {
      const emails = await tx.ispyEmail.findMany({ where: { copyId: copy.id }, orderBy: { receivedAt: "asc" }, select: { id: true, feed: true, textBody: true, subject: true, receivedAt: true, listId: true, sendKind: true, publisherId: true } });
      const touched = new Set<string>();
      let n = 0;
      // The first send defines the copy; later sends stay only if their body matches it.
      for (const e of emails.slice(1)) {
        if (sameCopy(fingerprintCopy(e.textBody), copy)) continue;
        const next = await attachCopy(tx, { feed: e.feed, text: e.textBody, subject: e.subject, receivedAt: e.receivedAt, listId: e.listId, sendKind: e.sendKind, campaignId: null, publisherId: e.publisherId });
        if (next.copyId === copy.id) continue;
        await tx.ispyEmail.update({ where: { id: e.id }, data: { copyId: next.copyId, copyMatch: next.how } });
        touched.add(next.copyId);
        n += 1;
      }
      if (n) {
        await refreshCopyCounters(tx, copy.id);
        for (const id of touched) await refreshCopyCounters(tx, id);
        // Notes are rewritten on the next catch-up.
        await tx.ispyCopy.updateMany({ where: { id: { in: [copy.id, ...touched] } }, data: { brainSyncedAt: null } });
      }
      return n;
    }, { timeout: 120_000 });
  }
  const next: Progress = { after: copies.at(-1)?.id ?? progress.after, done: copies.length < batch, moved: progress.moved + moved };
  await ispyDb((tx) => tx.ispySetting.upsert({ where: { key: KEY }, create: { key: KEY, value: next as unknown as Prisma.InputJsonValue }, update: { value: next as unknown as Prisma.InputJsonValue } }));
  return { checked: copies.length, moved, done: next.done };
}
