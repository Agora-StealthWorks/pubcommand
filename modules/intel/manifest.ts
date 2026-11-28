import { defineModule } from "@pubcommand/core";

export const manifest = defineModule({
  id: "intel",
  slug: "intel",
  name: "iSpy",
  description: "iSpy: one shared feed of what every publisher mails (FinPub and Health), split into Internal, External and Affiliate Lists, with copy-reuse tracking, new-promo detection by landing page, niche-wide trends and Send to Promo Analyzer. My captures keeps an org's own private uploads, Gmail and videos.",
  nav: [{ label: "iSpy", href: "/ispy", permission: "intel.read" }],
  routes: [{ path: "/ispy", title: "iSpy" }],
  permissions: [
    { key: "intel.read", description: "Read the iSpy feed, copies, promos, trends and My captures" },
    { key: "intel.write", description: "Send iSpy items to Promo Analyzer, report not-a-promo or duplicates, and manage My captures (uploads, Gmail, videos, settings)" },
  ],
  events: [{ name: "intel.radar.ready", description: "A weekly Promo Radar was built" }],
  jobs: [
    { name: "intel.gmail-sync", description: "Pull new publication email from connected Gmail inboxes, then extract it" },
    { name: "intel.radar", description: "Build the weekly Promo Radar for each brand" },
    { name: "intel.digest", description: "Send the weekly Promo Radar digest to Slack and/or email" },
    { name: "intel.video-capture", description: "Capture queued publication videos (Rev AI transcript, screenshots), one at a time" },
    { name: "ispy.inbox-poll", description: "Pull iSpy's MachineMail inboxes and refresh copy notes" },
    { name: "ispy.gmail-sync", description: "Pull iSpy's legacy Gmail inboxes and affiliate seeds" },
    { name: "ispy.promo-scan", description: "Resolve landing pages and match promos" },
    { name: "ispy.trends", description: "Build weekly niche-wide trends" },
    { name: "ispy.digest", description: "Send the daily iSpy digest" },
    { name: "ispy.import-legacy", description: "Import the old iSpy database on request" },
  ],
  settingsSchema: {
    type: "object",
    additionalProperties: false,
    properties: { autoExtract: { type: "boolean" } },
  },
  planEntitlement: "intel",
});
