---
title: "Link research to big ideas and promo projects"
date: 2026-12-04
summary: "You can now link a research project to one of your big ideas and to a promo project. Research for your big idea stays private to you until its copy platform is sent, then it moves to the promo project for your team."
apps: [research, copy-tools, editorial]
---

Research Extractor projects link to a Big Idea and/or a promo project, by id (`research_projects.idea_id`,
`research_projects.promo_project_id`, added in step 1; no new migration).

- **Pickers**: "Big idea" (the person's own ideas in the brand) and "Promo project" (projects in the brand, Calendar
  access) on New project and in Sharing & settings → Linked to. A new page per Big Idea (`/copy-tools/ideas/<id>`) and
  the promo project page each have a **Research projects** card: linked research, **+ Link** (link existing or start
  new research) and ✕ to unlink. Only the research's owner links it to their own idea; owners and admins of the
  research link and unlink promo projects. Every link and unlink is audited on the research project (ids only);
  unlinking counts as a delete for AI agents.
- **Owner-only rule**: research linked to an idea and to no live promo project is visible only to the idea's owner
  (read-only to a platform super admin). Organization admins, shares, people who can open projects, the public link,
  the Brain (its note is removed), Usage snapshots and other people's agents do not see it. All readers go through
  `features/research/visibility.ts` (list and search, page, exports, agent routes, capture page, public page, Brain).
  Usage now never snapshots a Big Idea or an unsent copy platform either.
- **Moving the link**: sending the idea's copy platform sets the promo project on the idea's research in the same
  transaction; the research then follows the project (everyone who can open the project may read it). While the
  promo is a draft the research stays out of the Brain and Usage; it is taught when the promo goes live (hooked into
  the project's `teachProject`). A Master Brain copy of a removed research note is soft-deleted.
- **Sharing safety**: linking an idea turns the public link off; unlinking says plainly what turns back on (admins,
  shares, the Brain) and leaves the public link off. New project with a picked link checks first and creates the
  research with its links in one step. A super admin's view of owner-only research is labelled "Owner-only (you are
  viewing as super admin)" and logged on the platform audit log (`research_project.viewed`); the bypass covers
  owner-only research only. Taking a project off the Calendar clears its research's project link and keeps
  the idea link (owner-only again). Linking an idea whose platform was already sent puts the research on its project.
- **AI agents**: `list_linked_research`, `link_research`, `unlink_research`; `get_research_project` shows the links
  and `owner_only`.
