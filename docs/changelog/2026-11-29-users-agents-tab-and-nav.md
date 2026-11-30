---
title: AI agents have their own tab in Users, and the menu always shows the page you are on
date: 2026-11-29
summary: In the console, Users now has two tabs, People and AI agents, so agents no longer mix in with people. The left menu now always highlights the page you are on, in the console and in organizations.
apps: [console, dashboard]
---

- **Users tabs** (`apps/web/src/app/sites/admin/users/page.tsx`): **People** leaves out every `ai_agents.user_id`; **AI agents** (`?tab=agents`, read with bypass_rls) lists name, platform, organization (or "Platform console"), owner, last active and status, linking to the agent's account page. Search works on both tabs.
- **Nav highlight fix:** the console nav (`components/admin-nav.tsx`) and the organization nav and page title (`components/org-nav.tsx`) moved to client components using `usePathname`. The shells' layouts are not re-rendered on client navigation, so the pathname from the layout's request kept the previous page (e.g. Track Record) highlighted after moving to Users.
