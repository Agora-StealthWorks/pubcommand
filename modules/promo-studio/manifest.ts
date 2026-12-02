import { defineModule } from "@pubcommand/core";

export const manifest = defineModule({
  id: "promo-studio",
  slug: "promo-studio",
  name: "Promos",
  description: "Upload promos, get a full copy analysis, and teach the brand Brain.",
  // The sidebar shows "Promos" with three sub-items. The first sub-item shares the app's own href, so it replaces the
  // sidebar's usual "Overview". The Analyzer's tool tabs (copy lab, performance…) count as Promo Analyzer.
  nav: [
    { label: "Promos", href: "/promo-studio", permission: "promo.read" },
    { label: "Promo Directory", href: "/promo-studio", permission: "promo.read" },
    {
      label: "Promo Analyzer",
      href: "/promo-studio/new",
      permission: "promo.read",
      match: ["/promo-studio/copy-lab", "/promo-studio/performance", "/promo-studio/lessons", "/promo-studio/publishers", "/promo-studio/bulk", "/promo-studio/training"],
    },
    { label: "Promo Model", href: "/promo-studio/model", permission: "promo.read" },
  ],
  routes: [
    { path: "/promo-studio", title: "Promo Directory" },
    { path: "/promo-studio/new", title: "Promo Analyzer" },
    { path: "/promo-studio/model", title: "Promo Model" },
    { path: "/promo-studio/copy-lab", title: "Copy lab" },
    { path: "/promo-studio/performance", title: "Promo performance" },
    { path: "/promo-studio/lessons", title: "Lessons learned" },
    { path: "/promo-studio/publishers", title: "Publishers & gurus" },
    { path: "/promo-studio/bulk", title: "Bulk re-analyze" },
    { path: "/promo-studio/training", title: "Packager training library" },
  ],
  permissions: [
    { key: "promo.read", description: "Read promotions" },
    { key: "promo.write", description: "Edit promotions" },
    { key: "promo.approve", description: "Approve promotions" },
  ],
  events: [{ name: "promo.approved", description: "A promotion was approved" }],
  jobs: [
    { name: "promo.publish", description: "Publish an approved promotion" },
    { name: "promo-studio.bulk-reanalyze", description: "Run queued promo re-analyses, two at a time" },
    { name: "promo-studio.sheets-sync", description: "Sync promo performance from Google Sheets" },
  ],
  settingsSchema: {
    type: "object",
    additionalProperties: false,
    properties: { requireApproval: { type: "boolean" } },
  },
  planEntitlement: "promo-studio",
});
