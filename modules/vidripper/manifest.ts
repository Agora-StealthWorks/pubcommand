import { defineModule } from "@pubcommand/core";

/**
 * VidRipper as its own organization app. Its pages and data are iSpy's videos (intel_videos,
 * per organization and brand; code in modules/intel and apps/web/src/features/intel), so an
 * organization can turn VidRipper on without iSpy. The capture job (intel.video-capture) is
 * declared by the intel module and runs for every queued video.
 */
export const manifest = defineModule({
  id: "vidripper",
  slug: "vidripper",
  name: "VidRipper",
  description:
    "VidRipper: capture publication videos (sales pages, webinars, YouTube, Vimeo, Wistia, Vidalytics) into the brand's private captures, with a Rev AI transcript, screenshots, the AI read and Send to Promo Analyzer. The PubCommand Extension captures from the page you are on.",
  nav: [{ label: "VidRipper", href: "/vidripper", permission: "vidripper.read" }],
  routes: [{ path: "/vidripper", title: "VidRipper" }],
  permissions: [
    { key: "vidripper.read", description: "See the brand's captured videos, transcripts and screenshots" },
    { key: "vidripper.write", description: "Capture videos, edit their promo name and code, assign publishers, delete and send to Promo Analyzer" },
  ],
  events: [],
  jobs: [],
  settingsSchema: { type: "object", additionalProperties: false, properties: {} },
  planEntitlement: "vidripper",
});
