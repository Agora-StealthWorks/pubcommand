import { defineJob } from "@/lib/jobs/types";
import { backfillPublishers, drainVideoQueue } from "@/features/intel/video";
import { backfillAllRegistryLinks } from "@/features/intel/registry";

/**
 * Safety net for the video queue. A paste starts its capture right away; this
 * picks up anything left waiting (a restart, a capture queued while another ran).
 * Captures run one at a time. Each run also gives videos and emails that were
 * never matched their iSpy publisher, and links unlinked ones to the registry's gurus and lists.
 */
export const intelVideoCapture = defineJob({
  name: "intel.video-capture",
  description: "Capture queued videos (download, Rev AI transcript, screenshots, AI extraction), one at a time, match unmatched videos and emails to iSpy publishers, and link them to registry gurus and lists.",
  schedule: "*/5 * * * *",
  timeoutMs: 55 * 60_000,
  async run() {
    const matched = await backfillPublishers().catch((error: unknown) => {
      console.error("[intel] publisher backfill failed", error);
      return { videos: 0, emails: 0 };
    });
    // Then link emails and videos not yet linked to the registry's gurus and lists (any brand, bounded).
    const registryLinked = await backfillAllRegistryLinks().catch((error: unknown) => {
      console.error("[intel] registry link backfill failed", error);
      return 0;
    });
    return { ...(await drainVideoQueue({ budgetMs: 50 * 60_000 })), matched, registryLinked };
  },
});
