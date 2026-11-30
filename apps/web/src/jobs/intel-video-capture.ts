import { defineJob } from "@/lib/jobs/types";
import { backfillPublishers, drainVideoQueue } from "@/features/intel/video";

/**
 * Safety net for the video queue. A paste starts its capture right away; this
 * picks up anything left waiting (a restart, a capture queued while another ran).
 * Captures run one at a time. Each run also gives videos and emails that were
 * never matched their iSpy publisher.
 */
export const intelVideoCapture = defineJob({
  name: "intel.video-capture",
  description: "Capture queued videos (download, Rev AI transcript, screenshots, AI extraction), one at a time, and match unmatched videos and emails to iSpy publishers.",
  schedule: "*/5 * * * *",
  timeoutMs: 55 * 60_000,
  async run() {
    const matched = await backfillPublishers().catch((error: unknown) => {
      console.error("[intel] publisher backfill failed", error);
      return { videos: 0, emails: 0 };
    });
    return { ...(await drainVideoQueue({ budgetMs: 50 * 60_000 })), matched };
  },
});
