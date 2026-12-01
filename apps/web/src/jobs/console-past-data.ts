import { defineJob } from "@/lib/jobs/types";
import { copyPackagerIntoConsole, copyVideosIntoConsole } from "@/features/console/past-data";

/**
 * Keep the admin console's Packager library and VidRipper current with every
 * organization: training examples (not tied to a promo) and captured videos are
 * copied in batches. Promos are never copied: the console reads the originals
 * (one promo, one row, docs/PROMO-MODEL.md). Originals are never changed.
 */
export const consolePastData = defineJob({
  name: "console.past-data",
  description: "Copy Packager training examples and captured videos from every organization into the admin console (promos are not copied).",
  schedule: "40 * * * *",
  async run() {
    const packager = await copyPackagerIntoConsole();
    const videos = await copyVideosIntoConsole({ limit: 80 });
    return { examples: packager.examples ?? 0, videos: videos.copied ?? 0, videosLeft: videos.remaining ?? 0 };
  },
});
