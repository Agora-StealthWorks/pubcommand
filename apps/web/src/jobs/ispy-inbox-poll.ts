import { defineJob } from "@/lib/jobs/types";
import { catchUpCopies, detachAffiliateLists, markSilentInboxes, pollMachineMail } from "@/features/ispy/pipeline";
import { deleteDuplicateInboxes, syncListsToAssignments } from "@/features/ispy/merge";
import { restructureToBrands } from "@/features/ispy/structure";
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
    // Organization → publisher, brand → publication, Publication Setup record → list: older
    // publications that stood for a record become lists of their brand (once; then a no-op).
    const restructured = await restructureToBrands().catch((error: unknown) => (console.error("[ispy] restructure failed", error), { converted: 0 }));
    // Recent Publication Setup records iSpy has not taken in yet.
    const provisioned = await provisionMissedPublications().catch(() => 0);
    const duplicates = { inboxesDeleted: (await deleteDuplicateInboxes().catch(() => ({ deleted: 0 }))).deleted };
    // Brands' list assignments (Editorial → Stats) become lists of their iSpy publications.
    const assigned = await syncAssignedLists().catch(() => ({ added: 0, linked: 0 }));
    // …and iSpy lists linked to a record are set up in that organization's list assignments.
    const setUpInOrgs = await syncListsToAssignments().catch(() => 0);
    const polled = await pollMachineMail();
    // Mail stored by the webhook: find its promos, then extract new copies and write notes.
    const promos = await scanPendingPromos(80);
    const notes = await catchUpCopies();
    const silent = await markSilentInboxes((await readIspySettings()).silenceDays);
    return { affiliateListsRetired: affiliates.lists, publicationsProvisioned: provisioned, assignedListsAdded: assigned.added, listAssignmentsAdded: setUpInOrgs, publicationsMadeLists: restructured.converted, duplicateInboxesDeleted: duplicates.inboxesDeleted, ...polled, promosScanned: promos.scanned, promosFound: promos.found, ...notes, silent };
  },
});
