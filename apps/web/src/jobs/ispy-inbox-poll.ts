import { defineJob } from "@/lib/jobs/types";
import { catchUpCopies, detachAffiliateLists, markSilentInboxes, pollMachineMail } from "@/features/ispy/pipeline";
import { deleteDuplicateInboxes, syncListsToAssignments } from "@/features/ispy/merge";
import { restoreRecordPublications } from "@/features/ispy/structure";
import { resplitCopies } from "@/features/ispy/copy-repair";
import { refileAllCopyNotesOnce } from "@/features/ispy/brain";
import { syncRegistryNotes } from "@/features/ispy/registry-note";
import { provisionMissedPublications } from "@/features/ispy/provision";
import { syncAssignedLists } from "@/features/ispy/assigned-lists";
import { scanPendingPromos } from "@/features/ispy/promos";
import { readIspySettings } from "@/features/ispy/settings";

/** Every 15 minutes: pull MachineMail inboxes (the webhook is the fast path), then refresh copy notes. */
export const ispyInboxPoll = defineJob({
  name: "ispy.inbox-poll",
  description: "Pull new mail from iSpy's MachineMail inboxes, resolve pending promos, extract new copies, refresh notes and mark silent inboxes.",
  schedule: "*/15 * * * *",
  timeoutMs: 14 * 60_000,
  async run() {
    const affiliates = await detachAffiliateLists();
    // Publication Setup records that were briefly filed as lists of a brand get their publications back (once; then a no-op).
    const restored = await restoreRecordPublications().catch((error: unknown) => (console.error("[ispy] restore failed", error), { restored: 0 }));
    // Recent Publication Setup records iSpy has not taken in yet.
    const provisioned = await provisionMissedPublications().catch(() => 0);
    const duplicates = { inboxesDeleted: (await deleteDuplicateInboxes().catch(() => ({ deleted: 0 }))).deleted };
    // Brands' list assignments (Editorial → Stats) become lists of their iSpy publications.
    const assigned = await syncAssignedLists().catch(() => ({ added: 0, linked: 0 }));
    // …and iSpy lists linked to a record are set up in that organization's list assignments.
    const setUpInOrgs = await syncListsToAssignments().catch(() => 0);
    // Copies that wrongly grouped different emails are re-checked (one-time, in batches).
    const resplit = await resplitCopies().catch((error: unknown) => (console.error("[ispy] copy re-check failed", error), { checked: 0, moved: 0, done: false }));
    const polled = await pollMachineMail();
    // Mail stored by the webhook: find its promos, then extract new copies and write notes.
    const promos = await scanPendingPromos(80);
    // Brain: the map of publishers → brands → publications → lists (as on the Publications page),
    // and, once after the 2026-11-29 reorganisation, every copy note re-filed under it.
    const registryNotes = await syncRegistryNotes().catch((error: unknown) => (console.error("[ispy] registry note failed", error), 0));
    await refileAllCopyNotesOnce().catch(() => undefined);
    const notes = await catchUpCopies();
    const silent = await markSilentInboxes((await readIspySettings()).silenceDays);
    return { affiliateListsRetired: affiliates.lists, publicationsProvisioned: provisioned, assignedListsAdded: assigned.added, listAssignmentsAdded: setUpInOrgs, publicationsRestored: restored.restored, duplicateInboxesDeleted: duplicates.inboxesDeleted, copiesRechecked: resplit.checked, registryNotesWritten: registryNotes, sendsMovedToTheirOwnCopy: resplit.moved, ...polled, promosScanned: promos.scanned, promosFound: promos.found, ...notes, silent };
  },
});
