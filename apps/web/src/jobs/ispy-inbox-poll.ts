import { defineJob } from "@/lib/jobs/types";
import { catchUpCopies, detachAffiliateLists, markSilentInboxes, pollMachineMail } from "@/features/ispy/pipeline";
import { resolveSetupDuplicates, syncListsToAssignments } from "@/features/ispy/merge";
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
    // Recent Publication Setup records iSpy has not taken in yet.
    const provisioned = await provisionMissedPublications().catch(() => 0);
    // Publications set up twice (Publication Setup made a copy of one iSpy already had): merge.
    const duplicates = await resolveSetupDuplicates().catch(() => ({ publications: 0, publishers: 0, inboxesDeleted: 0 }));
    // Brands' list assignments (Editorial → Stats) become lists of their iSpy publications.
    const assigned = await syncAssignedLists().catch(() => ({ added: 0, linked: 0 }));
    // …and iSpy lists linked to a record are set up in that organization's list assignments.
    const setUpInOrgs = await syncListsToAssignments().catch(() => 0);
    const polled = await pollMachineMail();
    // Mail stored by the webhook: find its promos, then extract new copies and write notes.
    const promos = await scanPendingPromos(80);
    const notes = await catchUpCopies();
    const silent = await markSilentInboxes((await readIspySettings()).silenceDays);
    return { affiliateListsRetired: affiliates.lists, publicationsProvisioned: provisioned, assignedListsAdded: assigned.added, listAssignmentsAdded: setUpInOrgs, duplicatePublicationsMerged: duplicates.publications, duplicatePublishersMerged: duplicates.publishers, duplicateInboxesDeleted: duplicates.inboxesDeleted, ...polled, promosScanned: promos.scanned, promosFound: promos.found, ...notes, silent };
  },
});
