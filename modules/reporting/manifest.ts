import { defineModule } from "@pubcommand/core";

export const manifest = defineModule({
  id: "reporting",
  slug: "reporting",
  name: "Reporting",
  description: "Sales and list sizes (Pub Size) for your organization's publications, from PubCommand's daily reports.",
  nav: [
    { label: "Reporting", href: "/reporting", permission: "reporting.read" },
    { label: "Sales", href: "/reporting", permission: "reporting.read" },
    { label: "Pub Size", href: "/reporting/pub-size", permission: "reporting.read" },
  ],
  routes: [
    { path: "/reporting", title: "Sales" },
    { path: "/reporting/pub-size", title: "Pub Size" },
  ],
  permissions: [{ key: "reporting.read", description: "See sales and list sizes of the organization's own publications" }],
  events: [],
  jobs: [],
  settingsSchema: { type: "object", additionalProperties: false, properties: {} },
  planEntitlement: "reporting",
});
