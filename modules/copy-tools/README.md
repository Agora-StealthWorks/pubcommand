# Copy tools

Route: `/copy-tools`. Module id `copy-tools`. Permissions: `copy-tools.read`, `copy-tools.write`, `copy-tools.settings` (admin). Plan entitlement: `copy-tools`.

Where a promo starts: a private big idea, then the copy platform (the brief that kicks off the promo). Sending a copy platform creates the promo project and its draft promo, which the Calendar's Promo projects pipeline then follows (Draft → Copy review → Legal review → Live).

The sidebar shows **Copy tools** with three sub-items: **Big Ideas**, **Copy platforms** and **Research Extractor**. Research Extractor is its own app (module `research`: its permissions, plan and `/research` pages are unchanged); while a person can open Copy tools it has no sidebar entry or dashboard card of its own and its pages carry the Copy tools tabs (`lib/apps.ts` card field `under`). Everyone who could use Research Extractor got Copy tools (migration `20261205100000_copy_tools_app`).

## Big Ideas (Big Idea Tracker)

- One person's ideas: a title, the idea in about a paragraph (at most 2,000 characters) and the registry publication it is for. Status New, Exploring or Parked; "Platform created" is shown once one of its platforms was sent (never stored).
- **Private**: every read filters on the owner. Organization admins, other platform admins, the Brain and AI agents never see other people's ideas. (A platform super admin may see everyone's, from the console: not built yet.) Audit rows name the idea, never its words.
- Buttons: **Create copy platform** (a new platform with the idea's title, publication and paragraph as the premise), **Create research project** (a Research Extractor project linked to the idea, `research_projects.idea_id`; needs Research Extractor edit access), Edit, status, Delete (soft).
- **The idea's page** (`/copy-tools/ideas/<id>`, click the idea's title; owner only): the idea, its copy platform, and the **Research projects** card: the research linked to the idea, **+ Link** (link one of your own research projects, or **New research for this idea**) and ✕ to unlink (the research is kept).
- **Research linked to an idea is owner-only** until the idea's copy platform is sent: only the idea's owner (and a platform super admin) sees it; organization admins, shares, the public link, the Brain, Usage and other people's AI agents do not. When the platform is sent, the research moves to the new promo project (same transaction) and follows the project's visibility (modules/research/README.md "Links").

## Copy platforms

- The same form as MTARIX: **Basics** (date, copywriter*, promo title*, publication*, format, guru(s)), **The Big Idea** (premise*, investment(s)), **Fulfillment reports** (featured report, bonus reports), **The Offer** (refund period, pricing, new guarantees), **Important notes** (catalyst date, CUB date, legal review date, anything else). * = needed to send.
- Records are ids, never names: the copywriter is an organization member (stored in the sections JSON as a user id), the publication a registry publication of the brand, gurus registry gurus linked to the brand's publications. Server actions check each id belongs to this brand.
- An unsent platform is its author's only. Sent platforms are visible to everyone in the brand who can open Copy tools.
- **Review and send**: shows the usual recipients, an "Add someone" box, and the email subject and body (editable, from the brand's template). No approval step. **Send** (`features/copy-tools/send.ts`), in one transaction:
  - first send: creates the promo (`promos`, `lifecycle = 'draft'`, `visibility = 'organization'`, `visibility_source = 'draft'`, `source = 'copy_platform'`, registry publication and publisher, gurus as `promo_gurus` role guru) and its promo project (`promo_projects`, stage "Copy platform" or the first open stage, never the launch stage, owner = the sender, the copywriter as a `promo_project_people` copywriter), moves the title, publication and gurus off the platform (CHECK: a platform with a project holds none), numbers it v1 and links the idea's research projects to the project (they stop being owner-only; each move is audited as `research.promo_project.linked`);
  - a later version (**New version** on a sent platform): a copy of its sections on the same project, numbered v2, v3… when sent.
  - Then the "COPY PLATFORM" Word document (`features/copy-tools/docx.ts`, Calibri, the MTARIX layout) is emailed as an attachment through the organization's own Resend set-up (`sendOrgEmail`, the brand's sender; never a publication domain), logged as kind `copy_platform`. Its "Open the copy platform" link goes through `/copy-tools/platforms/<id>/open`, which switches the recipient to the platform's brand first. New versions of one project are numbered one at a time (the project row is locked while numbering). Without a Resend key the email is logged, not sent, and the page says so.
- **Download Word document** on a sent platform rebuilds the same document.
- Nothing from a draft promo goes to the Brain (docs/DATA-MODEL.md "Promo projects, drafts and Copy tools").

## Copy platform email (organization default and per brand)

In organization **Settings → Calendar** (section "Copy platform email"), for people who manage Settings or the Calendar's settings, or have `copy-tools.settings` (Owner and Admin). Pick **Organization default** or a brand at the top. The usual recipients, subject and body, with merge fields (`{{promoTitle}}`, `{{publication}}`, `{{copywriter}}`, `{{gurus}}`, `{{format}}`, `{{premise}}`, `{{version}}`, `{{senderName}}`, `{{brandName}}`, `{{platformLink}}`). Stored as `calendar_email_templates` rows of kind `copy-platform`: one per brand, and one organization default (`brand_id` empty). Sending uses the brand's own wording, else the organization default, else a built-in default (`loadPlatformTemplate`). The old `/copy-tools/settings` page redirects there.

## Roles

The built-in **Copywriter** role (Console → Roles template `copywriter`): everything an Editor has, plus `copy-tools.write` and `research.write`. Copy Chief is made by staff, not built in; the permission "View promo drafts" (`editorial.drafts.view_all`) is the Calendar's.

## Code

- `modules/copy-tools/platform.ts`: the sections, form reading, what is needed to send, the email template and merge, recipients, the Word document's lines, the start stage. `ideas.ts`: idea form and status. Unit tested in `copy-tools.test.ts`.
- `apps/web/src/features/copy-tools/`: `context.ts` (every page and action), `data.ts`, `actions.ts`, `send.ts`, `docx.ts`, `tabs.tsx`.
- Pages: `apps/web/src/app/sites/org/[slug]/copy-tools/`.

Every create, change, send and delete is in the audit log (`copy_idea`, `copy_platform`, `promo` (the draft promo a send creates), `promo_project`, `calendar_email_template`).
