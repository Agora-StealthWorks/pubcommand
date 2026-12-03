import { defineModule } from "@pubcommand/core";

export const manifest = defineModule({
  id: "performance",
  slug: "performance",
  name: "Track Record",
  description: "Portfolios, recommendations and a call archive, with gains recalculated from real prices.",
  nav: [
    { label: "Track Record", href: "/performance", permission: "performance.read" },
    { label: "Portfolio Manager", href: "/performance/portfolios", permission: "performance.read" },
    { label: "Sync & data checks", href: "/performance/sync", permission: "performance.read" },
    { label: "Settings", href: "/performance/settings", permission: "performance.write" },
  ],
  routes: [
    { path: "/performance", title: "Track Record" },
    { path: "/performance/portfolios", title: "Portfolio Manager" },
    { path: "/performance/sync", title: "Sync & data checks" },
    { path: "/performance/settings", title: "Track Record settings" },
    { path: "/performance/archive", title: "Call archive" },
    { path: "/performance/import", title: "Import recommendations" },
    { path: "/performance/reports", title: "Weekly report" },
  ],
  permissions: [
    { key: "performance.read", description: "See portfolios, positions, stats and the call archive" },
    { key: "performance.write", description: "Add, edit, close and import recommendations; manage portfolios, the call archive and public links" },
    {
      key: "performance.positions.edit",
      description: "Close, update and add positions in Private and Live portfolios (everyone who can see Track Record has it by default)",
      // Classified as read so the built-in read-only User role keeps it: on for everyone until a role takes it away.
      access: "read",
    },
  ],
  events: [{ name: "performance.position.closed", description: "A recommendation was closed" }],
  jobs: [
    { name: "performance.import-sync", description: "Re-sync recommendations from connected Google Sheets and Airtable tables" },
    { name: "performance.record-sync", description: "Re-read every publication's track record from the shared Airtable or its Google Sheet" },
    { name: "performance.price-refresh", description: "Refresh quotes and recompute peaks and splits" },
    { name: "performance.weekly-report", description: "Email the Friday weekly performance report to the chosen team members" },
    { name: "performance.weekly-summary", description: "Teach the brand Brain a weekly aggregate summary per portfolio" },
  ],
  settingsSchema: {
    type: "object",
    additionalProperties: false,
    properties: { timezone: { type: "string" } },
  },
  planEntitlement: "performance",
});
