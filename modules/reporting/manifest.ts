import { defineModule } from "@pubcommand/core";

export const manifest = defineModule({
  id: "reporting",
  slug: "reporting",
  name: "Reporting",
  description: "Sales, list sizes (Pub Size) and email send results (Mailings) for your organization's publications, from PubCommand's daily reports.",
  nav: [
    { label: "Reporting", href: "/reporting", permission: "reporting.read" },
    { label: "Sales", href: "/reporting", permission: "reporting.read" },
    { label: "Pub Size", href: "/reporting/pub-size", permission: "reporting.read" },
    { label: "Mailings", href: "/reporting/mailings", permission: "reporting.read" },
  ],
  routes: [
    { path: "/reporting", title: "Sales" },
    { path: "/reporting/pub-size", title: "Pub Size" },
    { path: "/reporting/mailings", title: "Mailings" },
  ],
  permissions: [{ key: "reporting.read", description: "See sales and list sizes of the organization's own publications" }],
  events: [],
  jobs: [],
  settingsSchema: { type: "object", additionalProperties: false, properties: {} },
  planEntitlement: "reporting",
});
