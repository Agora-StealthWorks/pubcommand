import { defineModule } from "@pubcommand/core";

export const manifest = defineModule({
  id: "copy-tools",
  slug: "copy-tools",
  name: "Copy tools",
  description: "Big ideas, copy platforms and research for promos, from the first idea to the promo project.",
  // The sidebar shows "Copy tools" with three sub-items. Research Extractor is its own app (module "research":
  // permissions, plan and /research pages unchanged) shown here as a sub-item while the organization has both.
  nav: [
    { label: "Copy tools", href: "/copy-tools", permission: "copy-tools.read" },
    { label: "Big Ideas", href: "/copy-tools", permission: "copy-tools.read" },
    { label: "Copy platforms", href: "/copy-tools/platforms", permission: "copy-tools.read" },
    { label: "Research Extractor", href: "/research", permission: "research.read" },
  ],
  routes: [
    { path: "/copy-tools", title: "Big Ideas" },
    { path: "/copy-tools/platforms", title: "Copy platforms" },
    { path: "/copy-tools/platforms/new", title: "New copy platform" },
    { path: "/copy-tools/platforms/:id", title: "Copy platform" },
    { path: "/copy-tools/platforms/:id/send", title: "Review and send" },
    { path: "/copy-tools/settings", title: "Copy platform email" },
  ],
  permissions: [
    { key: "copy-tools.read", description: "Open Copy tools: your own big ideas and copy platforms, and the copy platforms your organization has sent" },
    { key: "copy-tools.write", description: "Add big ideas, write copy platforms and send them (sending creates the promo project)" },
    {
      key: "copy-tools.settings",
      description: "Set who receives sent copy platforms and the email they get, for each brand",
      access: "admin",
    },
  ],
  events: [{ name: "copy-tools.platform.sent", description: "A copy platform was sent and its promo project created" }],
  jobs: [],
  settingsSchema: {
    type: "object",
    additionalProperties: false,
    properties: {},
  },
  planEntitlement: "copy-tools",
});
