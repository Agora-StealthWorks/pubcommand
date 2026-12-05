import { defineModule } from "@pubcommand/core";

export const manifest = defineModule({
  id: "editorial",
  slug: "editorial",
  name: "Calendar",
  description: "Live events, editorial issues and promos for every publication, on one calendar.",
  nav: [{ label: "Calendar", href: "/editorial", permission: "editorial.read" }],
  routes: [
    { path: "/editorial", title: "Running list" },
    { path: "/editorial/calendar", title: "Calendar" },
    { path: "/editorial/timeline", title: "Timeline" },
    { path: "/editorial/upcoming", title: "Upcoming editorial: issues, updates and livestreams from today on" },
    { path: "/editorial/planner", title: "Editorial Calendar: plan the issues the publishing schedules need" },
    { path: "/editorial/analytics", title: "Analytics: send results by week, month or quarter (from Reporting)" },
    { path: "/editorial/whats-working", title: "What's Working: the best issues of the last 30 days, explained" },
    { path: "/editorial/events/:id", title: "Event" },
    { path: "/editorial/issues/:id", title: "Issue" },
    { path: "/editorial/promos", title: "Promo projects" },
    { path: "/editorial/promos/:id", title: "Promo project" },
    { path: "/editorial/tickers", title: "Tickers (finance brands)" },
    { path: "/editorial/sync", title: "Sync: subscribe links and Microsoft 365 / Google calendars" },
  ],
  permissions: [
    { key: "editorial.read", description: "See the calendar, issues, events and promos" },
    { key: "editorial.write", description: "Add and edit events, issues and promos" },
    { key: "editorial.publish", description: "Publish editorial items" },
    {
      key: "editorial.settings",
      description: "Calendar settings: promo project stages and the copy platform email, for the organization and each brand",
      access: "admin",
    },
    {
      key: "editorial.drafts.view_all",
      description: "View promo drafts: read every promo project's draft copy before the project reaches the stage that opens it",
      access: "admin",
    },
  ],
  events: [{ name: "editorial.item.published", description: "An editorial item was published" }],
  jobs: [
    { name: "editorial.series-extend", description: "Keep open-ended recurring series planned six months ahead" },
    { name: "editorial.brain-catchup", description: "Teach the brand Brain about issues and events saved elsewhere" },
    { name: "editorial.ticker-prices", description: "Prices for tickers mentioned in editorial (finance brands)" },
    { name: "editorial.calendar-sync", description: "Push Calendar changes to connected Microsoft 365 and Google calendars" },
    { name: "editorial.schedule-feed", description: "Put every publishing schedule's slots on the Calendar up to its plan-ahead horizon (Indefinite: a rolling window, topped up daily)" },
    { name: "editorial.draft-analysis", description: "Promo projects: run waiting draft analyses and retry interrupted ones" },
  ],
  settingsSchema: {
    type: "object",
    additionalProperties: false,
    properties: { defaultSection: { type: "string" } },
  },
  planEntitlement: "editorial",
});
