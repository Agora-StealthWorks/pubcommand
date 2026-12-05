# Data model: one record per real thing

PubCommand keeps **one canonical record for every real-world thing** (a publisher, a publication, a guru, a promo, a
sale…) and **one place where admins edit it**. Every app links to that record by its id and reads the name, code and
other identity fields from it when it shows them. Nothing keeps its own copy. This keeps the data consistent: an admin
renames a publication or fixes a pub code once, and every app, the Brain and the AI agents see the change.

The rule for coding agents is in `AGENTS.md` ("One record per real thing").

## Who owns what

| Real thing | Owner (the one record) | Where admins edit it |
| --- | --- | --- |
| Publishing group, publisher, brand / franchise, publication (pub code, publication type), list, guru | The **Publications registry**: `ispy_publishers` (groups are publishers of type GROUP; a group can have several niches in `feeds`, e.g. Agora: FinPub and Health), `ispy_brands`, `ispy_publications`, `ispy_lists`, `ispy_gurus`, `ispy_guru_publications` | Console → **Publications**: each record's profile (Publishers, Brands, Publications, Gurus) and **Manage** (the full editor) |
| Publication type (Front-end, Back-end, Pro…) | `publication_types` (key, label, how the Promo Model grades it, order, archived). `ispy_publications.funnel` stores the key (a foreign key) | Console → Admin Settings → **Publication types** |
| Promo | The universal promo record: `promos` (with `promo_codes`, `promo_versions`) | The promo record page (console and organization sites, under Promos) |
| Organization and brand (who uses PubCommand, tenancy) | `organizations`, `brands`. Registry publishers and brands point at them (`linked_organization_id`, `linked_brand_id`) | Console → Organizations (with **Link to publisher**); organization Settings |
| Publication Setup details (description, offers, logo) | `calendar_publications`. A registry publication points at its record (`linked_calendar_publication_id`); the record's name and code are a cache of the registry's, kept in sync both ways (below) | Publication Setup (name and code: either place) |
| Sales | Reporting's `sales_records` | Console → Reporting |
| Promo results | `promo_pulls` (computed from sales) | Computed by the Promo Model |
| Promo project (a promo's planning: stage, dates, people) | `promo_projects`, one-to-one with its promo (`promo_id`) | Calendar → Promo projects (coming: tables only so far) |
| Draft copy of a promo | `promo_drafts` (the project's versions until launch, + `promo_draft_files`) | The promo project page → Drafts |
| Big idea | `copy_ideas` (private to its owner) | Copy tools → Big Ideas |
| Copy platform | `copy_platforms` (one row per version) | Copy tools → Copy platforms |
| Promo project stages | `promo_project_stages` (per organization) | Organization Settings → Calendar (coming) |
| Staff and users | `users` (with `platform_staff` and organization memberships) | Console → Users; organization Settings |

## The rules

1. **Link by id.** A table that needs a publisher, publication or guru stores its id (a foreign key), never its name.
   Promos store `publisher_ref_id`, `publication_ref_id` and `promo_gurus` rows.
2. **Read the name from the owner.** Pages, exports, Brain notes and agent answers look the name, pub code and
   publication type up from the owner when they show it.
3. **No copied identity fields.** No second copy of a name, code or alias anywhere else, including Brain notes. A
   stored, resolved value is allowed only with the owner's id beside it and recomputed when the owner changes. Example:
   `promos.bucket` (front-end / back-end) is recomputed from the linked publication's type (the type's Promo Model
   group), and `promos.bucket_source` says who decided it. A promo never stores its publication's type: pages that
   show "Pro" read it from the linked publication at display time.
4. **Free text is input only.** Text a person types or the AI extracts (the promo's old Publisher, Product and Guru
   fields, a review's OFFER and INTEL sections) is resolved to the owner: exact name, alias or code, ignoring case, a
   leading "the", punctuation and "&" vs "and". When it matches no record, or more than one, it goes to a review list
   (Console → Publications → **Unlinked promo fields**). It never creates a new record by itself; only a person does
   that, from the review list or the Publications page.
   **Publisher text resolves in this order** (`registry-core.ts#resolvePublisher`), each step only when the one before
   matched nothing: (1) a live publisher's name, alias or linked organization's name (or a sending domain); (2) a live
   brand's name or alias (`ispy_brands`: "Money and Markets", "The Oxford Club") → that brand's publisher; (3) an old
   name of a publisher or brand that was merged or folded into another ("Make it a brand of", Merge) → the live
   publisher it ended up in. The merge pointer is the platform audit (`ispy.publisher.merged`,
   `ispy.publisher.made_brand`, `ispy.brand.merged`: the removed record is the target, the keeper in `into` /
   `intoId`); chains are followed, and a removed record with no pointer is never guessed. Several matches are narrowed
   by the promo's organization, then by sending domains; matches of different publishers that nothing tells apart are
   ambiguous and go to review. Brands and old names of a publisher hidden from other organizations are hidden with it.
   Open review rows are **re-checked** against the registry as it is now: every night at the end of
   `promo-model.link-registry`, on demand (`promo-model.reresolve-reviews`, dry run supported, or **Re-check all** on
   Unlinked promo fields), and right after a publisher or brand is added, renamed, given aliases, merged or made a brand
   of another (only the rows naming it). A row whose text now names one record links the promo where that link is empty
   and closes; links a person set are never touched (`registry-links.ts#recheckOpenReviews`).
5. **Missing field? Add it to the owner.** When a feature needs something about a publication (a pub code, its funnel
   position), the field goes on the publication, and the feature reads it from there.
6. **One edit place.** Each owner has one page where admins edit it, and every change there is audited.

## Promo projects, drafts and Copy tools

Copy tools (`modules/copy-tools/README.md`) writes ideas and platforms, and sending a platform creates the promo and
its project. The Calendar's Promo projects pages show and change projects (board, project page, stages in
Settings → Calendar, the Drafts card and Go Live). Registry and brand changes keep these links whole (below,
"Keeping the links whole"). The path of a promo from idea to launch:

1. **Big idea** (`copy_ideas`): a person's private note, about a paragraph (at most 2,000 characters), with the
   registry publication it is for (`publication_id`). Only its owner (and a platform super admin) reads it: never other
   staff, organization admins, the Brain or agents acting for someone else. "Platform created" is shown from
   `copy_platforms.idea_id`, never stored.
2. **Copy platform** (`copy_platforms`): unsent (`status = 'draft'`) it is its author's; sent it is visible to the
   organization. The first platform of an idea has no project, so it holds its own `working_title`, `publication_id`
   and gurus (`copy_platform_gurus`). Sending creates the promo and its project and **moves** those to the promo
   (`promos.title`, `publication_ref_id`, `promo_gurus`), clearing them on the platform. A CHECK constraint stops a
   platform with a project from holding any of them, so the promo is the one place they live. Later versions (v2, v3)
   belong to the project from the start.
3. **Promo project** (`promo_projects`): the planning record, one-to-one with its promo. It has no name, publication
   or gurus of its own (it reads the promo's). Its `brand_id` is always the promo's (composite foreign key to
   `promos(id, brand_id)`, `ON UPDATE CASCADE`). Stage is a link to a row of `promo_project_stages` (rename once,
   shows everywhere). A stage list is the organization default (`brand_id` empty) or one brand's own (`brand_id`
   set); a brand uses its own list when it has one, else the default, never a mix. Names are unique within a list
   and each list has at most one launch stage (partial unique indexes). A stage in use cannot be deleted while a
   project points at it (`ON DELETE NO ACTION`): Settings → Calendar moves those projects to a stage the person picks
   first, and switching a brand between its own list and the default maps its projects by stage name (asking for any
   that do not match). Deleting a brand removes its own list. People: `promo_project_people` (copywriter, editor, viewer); writers who are not
   users are registry gurus linked to the promo (`promo_gurus`, role `copywriter`), never typed names. History:
   `promo_project_activity`. Composite foreign keys tie every child row (people, activity, drafts, platforms, and the
   research and calendar links) to its project's organization, so nothing can point at another organization's rows.
4. **Draft promo**: the project's promo row has `lifecycle = 'draft'`, `visibility = 'organization'`,
   `visibility_source = 'draft'` (CHECK constraints keep the three together), so other organizations never see it. It
   holds **no copy**. Draft copy lives in `promo_drafts`, which nothing in Promo Analyzer, the Promo Model or the Brain
   reads. Before the project first reaches a stage marked `opens_copy` (default CUB; `copy_opened_at` is stamped then
   and stays), the drafts are read only by the project owner, its people, holders of `editorial.drafts.view_all`
   (View promo drafts) and platform admins; no AI agent ever has that permission (`AGENT_NEVER_PERMISSIONS`).
   `promo_versions` has its own `status = 'draft'` for a live promo's unreleased versions; that is not a promo
   project's draft copy, which only ever lives in `promo_drafts`.

   **Draft promos are not promos yet.** Every promo reader that lists, counts, models, scores, compares or teaches
   leaves out `lifecycle = 'draft'`: Promo Analyzer lists and pages, the Promo Model (directory, collection, pipeline,
   scoring, results, best performers, market views and iSpy/market comparisons), dedupe, the console's past data and
   brain map, the agent promo tools, and every Brain writer (analysis notes, insights, re-teach, the Promo Model's
   Brain notes). Nothing from a draft promo reaches the Brain, the Master Brain or BrainChat. A single promo page read
   by id does not find a draft (the promo project page shows it). Prisma reads spread `NOT_DRAFT_PROMO`
   (`@pubcommand/db`); raw SQL writes `AND p.lifecycle <> 'draft'` inline. Readers that must see drafts (registry link
   upkeep, merges, imports by source) carry a `draft-promos: <reason>` comment. Lookups that ask "does a promo already
   own this code or text" (the copy import, the results-records job, the OxfordHub import) include drafts on purpose:
   a code a draft holds is skipped, never given a second promo, and no copy or results are attached to the draft.
   Reporting's code links (`promosForCreativeCodes`) never resolve to a draft.
   `apps/web/src/features/promos/draft-filter.test.ts` reads the source and fails when a promo read's `where`, a
   child-table read's `promo: { … }` filter, or a `FROM/JOIN promos` in a raw query (each occurrence) has neither.
   A draft's visibility is fixed: `readPromoVisibility` reports source `draft`, and `setPromoVisibility` refuses it
   with a message (the console's Visibility setting shows it read-only).
   Dedupe never touches a draft promo: `planDedupe` leaves drafts out, and a fold refuses a draft on either side. A
   live promo with a project may be planned and may win a fold (its project stays with it), but it is never folded
   away or moved: the plan skips such lines and `foldPromo` / `applyDedupe` refuse them. Dedupe never repoints
   `promo_projects`.
   **Drafts** (`promo_drafts`, one row per upload): numbered per project (`label` Draft 1, 2…, never reused), with
   `text` (the cleaned copy), `source` (pasted, docx, pdf), `note`, `created_by_id`, `word_count`. An uploaded file's
   bytes are in `promo_draft_files` (one per draft, tied to the draft and its organization). Removal is a soft delete
   (`deleted_at`, `deleted_by_id`); every reader leaves removed drafts out, and the draft that went live cannot be
   removed. The **analysis** of a draft lives only on its row: `analysis_status` (none, queued, running, done,
   failed), `analysis_trigger` (manual, stage, agent), `analysis` (JSON: score, band, group scores, what works, what to work
   on), `score` (0-100), `analyzed_at`, `analysis_error`. It is never written to `promo_readings`, predictions,
   `promo_versions` or the Brain. Every reader of draft text (project page, draft page, file download, agent tools,
   console) applies the visibility rule above on the server (`features/promo-projects/draft-access.ts`); everyone
   else gets the count only.
5. **Launch** (Go Live, `features/promo-projects/go-live.ts`): choosing Go Live, or moving the project to the stage
   marked `is_launch` (one per list), refuses when the project has no draft; otherwise, in one transaction, it turns
   the promo `live` (visibility back to the default, `visibility_source = 'default'`), writes the chosen draft (the
   newest when moved by stage) as the promo's copy and its live primary `promo_versions` row (an uploaded file becomes
   the promo's source file), links them (`promo_drafts.promo_version_id`, `promo_projects.live_draft_id`), stamps
   `launched_at` / `launched_by_id`, sets `copy_opened_at` if it was not set, and moves the project to the launch
   stage. Only a draft reader launches. The live promo is then queued for the Promo Analyzer like an upload. Then the launch event is kept in step
   and the Brain learns the promo. Moving the project out of the launch stage later keeps the promo live. A new
   project cannot start in the launch stage.

**Keeping the links whole.** Registry merges repoint the Copy tools links: a guru merge moves `copy_platform_gurus`
to the kept guru (a platform naming both keeps one row), and removing a guru takes it off copy platforms (Undo puts
it back on platforms not sent meanwhile); a publication merge moves `copy_ideas.publication_id` and
`copy_platforms.publication_id` to the kept publication (the merge audit records how many); removing a publication
clears them (Undo puts them back, except on a platform sent meanwhile, which reads its publication from its promo).
The publication clean-up job never removes a publication that a big idea or copy platform names.
Folding an organization brand into another (Console → Publications, `move-brand.ts`) moves its big ideas and unsent
copy platforms to the kept brand (no one else sees them, and nothing is deleted); a promo project follows its promo's
brand, and promos block a fold, so projects, their drafts and sent platforms are never orphaned.

Research projects link optionally to an idea (`research_projects.idea_id`) and/or a promo project
(`promo_project_id`), by id, never by a copied name. Calendar events, issues and CUB rounds link to a project with `promo_project_id`.

**Research links and who sees them.** Only the research's owner links it to an idea, and only to their own idea in
the same brand; a promo project must be live (not taken off the Calendar) and in the research's brand. Research
linked to an idea and to no live promo project is **owner-only**: the idea's owner sees it (a platform super admin
may read it); the admins' override, shares, the public link, the Brain, Usage snapshots and other people's AI agents
do not apply. Every research reader goes through `features/research/visibility.ts`. Sending the idea's copy platform
sets `promo_project_id` on the idea's research in the same transaction (`copy-tools/send.ts`); from then on it follows
the project: everyone who can open the project may read it. Taking a project off the Calendar clears its research's
`promo_project_id` and keeps `idea_id`, so research of an idea is owner-only again. Usage never snapshots a Big Idea
(`copy_idea` is in `SNAPSHOT_SKIP_TARGETS`), an unsent copy platform, owner-only research or research on a draft
promo. Research on a draft promo stays out of the Brain too; it is taught when the promo goes live (the project's
`teachProject`). When research leaves the Brain, its brand note is removed and a Master Brain copy learned from it
(`origin_source_ref = research-project:<id>`) is soft-deleted with a marker, and restored when the research teaches
again (copies staff deleted stay deleted). Linking an idea turns the research's public link off,
and unlinking never turns it back on. A super admin's view of someone's owner-only research is logged
(`research_project.viewed`).

**The switch-over from calendar promos.** Migration `20261206100000_calendar_settings_projects` ran
`promo_projects_from_calendar(org)` for every organization: each live `calendar_promos` row became one promo
project (`legacy_calendar_promo_id`, so a second run changes nothing). Its promo is never a duplicate: the Promo
Analyzer promo it came from (`legacy_promo_id`) when that exists and has no project, else the one promo of the
calendar promo's brand with the same title (trimmed, any case) and the same publication (when it has one) and no
project. With several such promos, or one with that title in another brand, none is linked, the project's history
says so ("Already launched: pick the matching promo" when it sits at the launch stage), and it gets a new draft promo
for a person to sort out. A project placed in another brand than its calendar promo gets a history note. The function
runs again at boot (`features/promo-projects/switch-over.ts`) for calendar promos made during the deploy window. A new promo (source `calendar`) is live only when the old promo launched: stage launched, live or
complete, the list's launch stage, or a launch date that has passed while it sat in an open stage past Idea.
Cancelled, tabled and idea promos stay drafts. The publication is the one registry
publication linked to its Publication Setup record; its Publication Setup editors become the registry gurus they
link to; copywriter names become project people only when they match one member's name exactly. Typed names that
match nothing are written into the project's history, never made into records. Events, issues and CUB rounds that
pointed at the calendar promo got its project's `promo_project_id`; new CUB rounds link the project. `calendar_promos`
is now history nothing in the app reads or writes.

**Copy platform email.** `calendar_email_templates` rows of kind `copy-platform`: one per brand and one
organization default (`brand_id` empty, one per kind). Sending a copy platform uses the brand's row, else the
default, else the built-in wording. Edited in Settings → Calendar. Every organization gets the default stages (MTARIX's list) from
`promo_project_stages_seed(org)`, which adds them only when the organization has none (the migration ran it for every
organization; `provisionOrganization` runs it for each new one).

## Publication types

The types a publication can have are one site-wide list, `publication_types` (platform table, `platform_only` RLS),
edited in Console → Admin Settings → **Publication types** (`/publication-types`, permission `platform.ispy.manage`,
linked from Publications). Each type has a fixed **key** (`front_end`, `back_end`, `pro`: what publications store), a
**label** (renamable), **Graded by the Promo Model as** (`model_group`: `front_end` | `back_end` | `own` = its own group
| `none` = not graded), a **position** (the list order: pickers and the wiki's sections follow it) and `archived_at`.
Seeded: Front-end (graded front-end), Back-end (back-end), Pro (its own group), Supplement (its own group: supplements are products, recorded as publications like a newsletter).

- `ispy_publications.funnel` stores the key, with a foreign key to `publication_types.key` (it replaced the old
  front_end / back_end check; existing values stayed as they were).
- Every picker (Publications quick add, profile edit, Manage, Reporting's missing publications) offers the live types
  in order; every save checks the value against the list (`publication-types/core.ts#parseTypeInput`, in
  `ispy/registry-save.ts` and `publications/edit.ts`). A label is accepted and stored as its key.
- **Archive** stops a type being offered; publications that have it keep it (their forms still offer it) and keep
  showing it, until someone changes them. Front-end and Back-end cannot be archived and their grading is fixed (they are
  the Promo Model's two groups and Reporting's FRONTEND / BACKEND); they can be renamed and moved.
- Labels everywhere (Publications pages, Pub Size, Brain notes, the promo record, the Promo Directory, agent tools) are
  read from the list at display time (`typeLabel`). A renamed type re-teaches its publications' Brain notes.
- The wiki and Publication Setup's list group publications by it: each type other than Front-end and Back-end (Pro…)
  gets its own section (`modules/pubsetup/groups.ts`), read from the publication's registry record.
- How the Promo Model uses it: `docs/PROMO-MODEL.md` ("Publication types and the model's groups").
- Every change is audited on the platform: `publication_type.created`, `.updated` (label and/or grading, with the
  previous values), `.reordered`, `.archived` (with how many publications have it), `.restored`; targetType
  `publication_type`, targetId the key. Changing a type's grading re-resolves the promos of its publications.

## Promos and the Publications registry

- A promo's **publisher**, **publication** and **gurus** come from the registry. The promo's old text columns
  (`publisher`, `product`, `gurus`) stay only as legacy input: they are shown greyed with "Link to Publications"
  until linked.
- Linking a promo to a publication links its publisher too (a publication has one publisher), and its guru when the
  publication has exactly one guru, or exactly one editor among several; otherwise the picker suggests them.
- **Every new promo a person creates** (the Upload form, agents and MCP tools) must link a registry publisher and at
  least one guru (`registry-core.ts#checkNewPromoLinks`); the server refuses without them. System jobs that create
  records from data (copy import, results records, backfill, imports) are exempt and leave what they cannot link to
  the review lists. Older promos without links show "Add publisher and guru" and can still be edited.
- **Pages show the registry's names.** Wherever a promo's publisher or gurus are shown (the Promo Analyzer's Bulk
  re-analyze list, a market promo's page, Console → Promo model → Duplicates), the name comes from the linked record
  (`registry-links.ts#displayNamesOf` / `loadPromoDisplayNames`); the old text shows only when the promo has no link of
  that kind. The wiki finds a publication's promos by `publication_ref_id` (text only for unlinked promos).
- Pickers and filters cascade from the registry relations: a publisher limits publications and gurus to its own; a
  publication sets its publisher and limits gurus to those linked to it; a guru limits publications to its own.
- A promo's **front-end / back-end** is resolved in this order (a publication type graded as its own group, Pro, or
  not graded comes first and gives no bucket): a person's override on the promo → its publication's
  funnel → the Analyzer promo type → Jev's guess (last resort) → unknown.
- The job `promo-model.link-registry` (nightly, after each Promo Model backfill, and from Usage → Jobs) fills empty
  links on every promo, never overwrites a link and never touches links a person set; a promo is also linked right
  after its review finishes.
- A promo's **Brain notes** name its publisher, publication and gurus from the links (with their `registry:<type>:<id>`
  keys). When the links change, the notes are re-taught from the stored analysis without the AI (same keys, notes a
  person edited kept); the weekly job `promo-model.reteach-notes` catches anything missed (`docs/PROMO-MODEL.md`).
- A Packager **training example** links its publication by `promo_training_examples.publication_ref_id` and reads the
  name from the registry; its old `publication` text is kept only for an example with no link.
- A creative code links its publication only through the **longest** pub code it starts with ("AWN1…" is AWN1, not
  AWN), and only among the promo's known publisher or, when none is known, its organization's own publishers.
- An organization only sees and links registry records it may see: a publisher marked "hide from other
  organizations" in iSpy (and its publications and only-there gurus) is left out of that organization's pickers,
  filters and automatic linking, unless the publisher is linked to that organization. The console sees everything.
- When a publication moves to another publisher, its promos' publisher moves with it, audited on each promo's
  organization.
- A creative code with Reporting results (`promo_pulls`) and no promo gets exactly one promo record (job
  `promo-model.results-records`), placed by its organization and brand and linked to the registry by id: first by its
  Reporting sales rows (below), then by its pub-code prefix; a code already on a promo (creative, alias, merged or in
  `promos.promo_code`) never gets a second one.
- Another organization's promo is never copied to show it: other organizations' rows in the Promo Directory and the console's complete
  Promo Directory read the owner's one record (`docs/PROMO-MODEL.md`).
- **Who sees a promo** is a field of the promo itself, not a copy: `promos.visibility` (organization | all | platform)
  with `visibility_source` (default | staff). The default is never stored: it is computed at read time from the
  promo's own links and creative code and the registry publisher's organization link (SQL
  `promo_default_visibility`), so it can never go stale (`docs/PROMO-MODEL.md`, "Who sees a promo").

Code: `apps/web/src/features/promo-model/registry-core.ts` (matching, cascading options, type order) and
`registry-links.ts` (database side, the job). Tables: `promo_gurus` (organization table, tenant row-level security) and
`registry_link_reviews` (platform table).

## iSpy captures (Intel) and the registry

An organization's own captured emails and videos (iSpy → My captures, VidRipper) use the same publishers, gurus and
lists as everything else. Intel keeps no parallel records: the old per-brand competitor list (`intel_competitors`) and
Intel's own expert and list entries (`intel_entities` of kind expert / list) are retired. Nothing reads or writes them;
their rows stay in the database unused. Topics (`intel_entities` of kind topic) are Intel's own and stay.

- **Publisher**: `intel_emails.ispy_publisher_id` / `intel_videos.ispy_publisher_id`, matched by sender address or
  domain (emails) or page host (videos), or set by hand. Every filter, the Promo Radar and the digest group by it.
- **Gurus**: `ispy_guru_ids` (emails and videos). Each expert name the AI reads is matched to a registry guru by exact
  name or alias (the usual normalizing), editors only (contributor-only gurus never match), narrowed by the capture's
  publisher. A name that matches none, or several, stays only as the extracted text (shown as "Not in Publications"); no guru is
  ever created from it.
- **List**: `intel_emails.ispy_list_id`. The registry list (lists live under their publication) whose name or synonym
  equals the sender's display name, among the email's publisher's lists; with no publisher, only a unique match. No
  list is created from a sender.
- Matching uses only what the organization may see: lists and gurus of a publisher hidden from other organizations
  are left out, as in the promo pickers. The links are recomputed when the email is stored or extracted, when its
  publisher changes, by the backfill (`registry_linked_at` empty) and by **Rebuild links** after Publications changes.
- **Names are read through the ids**: the publisher's name from `ispy_publishers`, the brand's from `brands`, the
  publication's name and pub code from its registry publication (else its Publication Setup record). The copied text
  columns (`publisher_name`, `assigned_brand_name`, `assigned_publication_name` / `_code`) are used only when there is
  no id (a publisher outside PubCommand has a typed publication and pub code).
- iSpy **Trends** count gurus the same way: a guru name on an iSpy email counts only when it is a registry guru (editor),
  under the guru's registry name.

Code: `apps/web/src/features/intel/registry-resolve.ts` (pure matching), `registry.ts` (database side) and `names.ts`.

## Reporting products: evidence, never records

Reporting's sales rows (`sales_records`) say which publisher sold which product under which creative code: `affiliate`
(the publisher, "Oxford Financial Group", or "AF: Paradigm Press" when an affiliate sold it), `item_code` (the
product's pub code, "BRK"), `item_name` ("BRK - The Oxford Income Letter"), `creative_code` and `pub_type`
(FRONTEND / BACKEND). A **Reporting product** is one distinct (affiliate, item code, item name), with its sales-row
counts. Products are **evidence** for the registry, never records: no publisher, publication or alias is ever created
from them, and no product name is stored anywhere else.

- **Affiliate → publisher:** the affiliate without its "AF: " prefix, matched exactly (the usual normalizing) to a
  registry publisher's name, one of its **aliases** (`ispy_publishers.aliases`, edited on the publisher's page under
  **Also called**; a renamed publisher keeps its old name as an alias) or its linked organization's name. An affiliate
  that matches no publisher is listed for review with a suggestion (the publisher whose name shares the most words);
  it is never added as an alias by a job. Staff add the alias.
- **Product → publication:** within that publisher only, the publication whose pub code is the item code, else the
  one whose name or alias is the item name without its "CODE - " prefix (a publication's own name beats another's
  alias).
- **Used by:** `publications.auto-map` (missing pub codes and funnels, below) and the jobs that place a creative code's
  promo (`docs/PROMO-MODEL.md`, "Where a code's promo goes": the code's most common affiliate and item code → publisher
  → publication → organization, before the pub-code prefix rule).

Code: `apps/web/src/features/promo-model/reporting-products.ts` (pure) and `reporting-products-db.ts` (the grouped SQL).

## Mailings: sheet text is evidence, links are ids

Agora's mailing sheet (`mailing_sends`, `mailing_offers`, `docs/REPORTING.md` Mailings) keeps the sheet's own text as
evidence (`elist_raw`, `list_code`, `affiliate_raw`, `offer_raw`, `item_affiliate_raw`) and links each send to the
registry by id: `publisher_id` (sender), `list_id` and `publication_id` (from the e-list code), and each offer line's
`item_publisher_id` (offer owner). Names shown in Reporting are read from the registry at read time; the sheet text is
shown only when nothing is linked.

- **Sender / offer owner → publisher:** the same rule as Reporting affiliates above (no "AF: ", exact name or alias).
- **E-list code → list:** a registry list whose editorial or dedicated pub code is the code; else whose name or
  synonym is the code or the e-list name; else a publication whose pub code is the code (or the code without "DED").
  Narrowed to the sender's publisher; two or more left is `ambiguous`, none is `unmatched`. Nothing is created: staff
  add the list or the code as a list synonym in Publications, then **Link lists again** (Sources).
- **Offer code → promo:** at read time through `promo_codes.code_key` (◆ mark), never stored.
- **Send → iSpy email:** `mailing_ispy_matches` (send id, email id, score, auto / review / confirmed / rejected).

## Publication Setup and the registry

A brand's own publications exist twice on purpose, as one record and its cache: the registry publication
(`ispy_publications`) owns the **name**, **pub code** and **funnel**; the Publication Setup record it links to
(`ispy_publications.linked_calendar_publication_id` → `calendar_publications`) keeps `name` and `code` as columns
because the Editorial calendar, send stats and many readers join on `calendar_publications.code`. They are kept
identical both ways:

- **Console → Publications saves a publication** (or a merge moves the link): its record takes the name and code. When
  the code changes, the record's calendar issues, list mappings (`calendar_list_mappings.pub_code`) and calendar promos
  (`calendar_promos.product`) are re-pointed to the new code in the same transaction (as a Publication Setup save
  does; `repointPubCode`). A
  code that another record of the brand already uses, or that does not fit Publication Setup's code format, is left as
  it was and the save shows a warning. Clearing a publication's code here keeps it cleared (the record's code is not
  written back). A merge only fills what is missing (it never renames either side) and its notice shows any warning.
  When the record changes, the Brain note and the brand's websites are refreshed, as after a Publication Setup save.
- **Publication Setup saves a record**: its registry publication takes the name and code (the code upper-cased, letters
  and digits only), but only when that publication's publisher is linked to the record's organization; otherwise
  nothing is written there and the save shows a warning. A code another publication of the same registry publisher
  already has is left as it was there, with a warning. If the update fails, the save says "Publications record not
  updated; it will be retried tonight". A new or imported record is provisioned into the registry first, then the
  registry publication takes the record's code if it has none; warnings from that step (no one sees a notice) go to
  the platform audit (`ispy.publication_setup.sync_warning`, with the warning kinds).
- **A registry publication of an organization's publisher gets its Publication Setup record.** The organization's
  wiki, VidRipper's Publication list and every other reader of Publication Setup only see publications that have a
  record. So when a person saves a registry publication (Manage, quick add, the profile's edit) whose publisher is
  linked to an organization and which has no record, one is made in that organization
  (`ensureSetupRecord` in `features/ispy/setup-sync.ts`): its brand is the registry brand's linked PubCommand brand,
  else the publisher's linked brand, else the organization's only brand; it takes the name (first 120 characters), the
  pub code (its type stays the registry's), and the registry publication is linked to it (`linked_calendar_publication_id`,
  `linked_brand_id`, `linked_organization_id`). A live record of that brand with the same pub code or name (or alias)
  is linked instead (never a duplicate). Skipped with a typed warning shown in the save's notice: no brand
  (`setup_no_brand`), no pub code or one Publication Setup cannot hold (`setup_no_code`), a matching record another
  registry publication already holds (`setup_record_taken`: Merge), a code an archived record holds
  (`calendar_code_clash`), a same-name record with a different pub code (`code_mismatch`: not linked, so its code is
  never overwritten), a publication already linked to another organization than its publisher's, or to a brand outside
  that organization (`setup_org_mismatch`: its own organization and brand links are never moved; they are only filled
  when empty). A publication already pointing at a record (even an archived one) is never touched, so an archived
  record is not brought back. Two saves at once (or a save and the nightly job): the second hits the unique pub code
  and re-runs the match once, linking the record the first made; any other failure is a `failed` warning (audited
  `ispy.publication_setup.sync_warning`). Automatic pushes never make a record: the `publications.auto-map` job's
  Reporting codes update a linked record only (`pushRegistryToSetup(…, { createSetupRecord: false })`), so an old
  publication left out of Publication Setup on purpose is not given one. Audited `pubsetup.publication.created` / `pubsetup.publication.registry_linked`
  (`calendar_publication`, metadata `via: publications_registry`) on the organization and
  `ispy.publication.setup_record_created` / `_linked` (`ispy_publication`) on the platform; the record's Brain note and
  the brand's websites are refreshed. The nightly job below does the same for registry publications made in the last
  14 days (a save whose follow-up failed); older ones get a record only when a person saves them. The job reports
  `setupRecordsCreated`, `setupRecordsLinked` and `setupRecordsSkipped`, logs each skip with its warning kind and keeps
  the kinds on the platform audit (`ispy.publication_setup.sync_warning`, target `ispy_publication`).
- **Names**: the registry allows 200 characters, Publication Setup 120. They are compared on the first 120 characters;
  a longer registry name is written to Publication Setup cut, and the cut name is never pushed back.
- **A registry publication that is renamed keeps its old name as an alias**, so promo text naming it still matches.
- **Pub type (one owner: the registry)**: a publication's type (Front-end, Back-end, Pro, Free…; Console → Admin
  Settings → Publication types) is only `ispy_publications.funnel`. Publication Setup keeps no copy: its Edit page's
  **Pub type** field (where the old Tier was) shows the registry type and a save writes it back to the registry record
  (`features/publication-types/setup-type.ts`, audited `ispy.publication.updated` with `via: publication_setup` on the
  platform and `pubsetup.publication.type_changed` on the organization; linked promos take the new type in the same
  transaction). Only for a registry publication whose publisher is linked to the record's organization; otherwise it
  is shown read-only. Every reader (Publication Setup's list and page, the wiki, websites' free / paid, Brain notes, AI
  tools) reads the type through `features/pubsetup/read.ts` (`publicationType`, `typeLabel`). The record's old
  `tier` column is no longer edited or filled. It only places a publication that has no registry type (not in
  Publications), and once, while its registry publication has no type, a Tier that names a type ("Free", "Front-end",
  "Back-end"; old "Free / lead gen") gives it that type (fill / repair, owned publications only); the Tier is then
  cleared (also when the type is chosen in Publication Setup), so a type someone clears is never brought back from it.
  A type changed in the console re-teaches the record's Brain note and refreshes the brand's websites. `pub_type` (the
  old Type) is left as it is.
- **The job `ispy.sync-publication-setup`** (nightly, and from Usage → Jobs) first gives recent registry publications of
  an organization's publisher their Publication Setup record (above), then fills what is missing on every linked
  pair (a registry publication with no code takes the record's; one with no type takes its record's old Tier when that
  names a type). A record whose
  Publication Setup update failed (platform audit `ispy.publication.setup_push_failed`, newer than the record's last
  successful sync) and whose name or code differs is pushed to the registry, under the same rules. Nothing else is
  pushed: a name that differs for any other reason is fixed by a person. Other names that differ are listed in the job's log and never overwritten;
  codes that differ are counted. Archived records are skipped. It is idempotent and audited on the platform with the
  counts; records it changes get their Brain note and websites refreshed.
- Every change to a record is audited on its organization (`pubsetup.publication.registry_synced`,
  `calendar_publication`); a change to the registry publication on the platform (`ispy.publication.setup_synced`).
  Warnings are typed: `calendar_code_clash`, `calendar_code_invalid`, `registry_code_clash`, `code_mismatch`,
  `not_owner`, `failed`.

**Editors are registry gurus.** A Publication Setup editor (`pubsetup_editors`) links to the registry guru it is
(`pubsetup_editors.ispy_guru_id`). The link is found automatically, when an editor is saved or linked to a publication,
on import and by the nightly job: the editor's name must match the name or an alias of exactly one guru that is on one
of the organization's linked registry publications or publishers. A guru with no publisher, or one tied only to another
publisher (a namesake at a competitor), is never linked by name alone. An editor that matches none or several stays
unlinked; a guru is never created from an editor's name. A linked editor's guru is also linked
(`ispy_guru_publications`, platform audit `ispy.guru.publications_linked`) to the registry publication of every
publication the editor writes for. The editor's page shows "Registry guru: <name>".

**Registry editors become Setup editors (the other direction).** Every registry guru that is an **editor** of an
organization's linked publisher gets a Publication Setup editor in that organization (`features/ispy/setup-editors.ts`).
A guru is an editor when it has an `editor` link (`ispy_guru_publications`) to one of the publisher's live publications,
or it is the publisher's own guru with no publication links at all. Contributor-only gurus (support staff seen in mail)
and ignored gurus never become Setup editors. Editors are per brand:

- A guru that edits a publication with a Setup record gets its editor in that record's brand, linked to the record.
  When the record had no editors, the first new editor (alphabetical by name) is `lead` and the others `co-editor`;
  otherwise they are `co-editor`.
- A guru that edits no recorded publication gets an editor with no publication link, in the first of: the linked brand
  of a registry publication it edits, the organization brand named like a linked publisher, the organization's first
  brand. Nothing is made when the guru already has a live editor in another brand of the organization. Every publisher
  linked to the organization is covered.
- The editor is the brand's editor already linked to the guru, else the one unlinked editor whose name or slug matches
  the guru's name or an alias (then linked to it: no duplicate), else the guru's registry-made editor with no links in
  another brand of the organization (moved into this brand, audit `pubsetup.editor.moved`: one editor per guru), else
  a new one (the guru's name, a slug unique in the brand, active, `pubsetup_editors.source = 'publications_registry'`).
  Bios and titles stay for staff to write. A staff-made editor (`source` null) is never moved.
- Brand websites (`features/websites/editors.ts`, used by the site API and the public pages) leave out a registry-made
  editor until it has a short bio, and every editor linked to a contributor-only guru. An editor added from
  Publications shows on the brand's website once it has a short bio. Staff-made editors show as before.
- Staff decisions win: nothing is removed or re-roled; an archived editor (or an archived namesake) stays archived and
  no new one is made in that brand; an editor staff unlinked from a record (org audit `pubsetup.editor.unlinked`) is
  not linked to it again; several same-name editors are left for staff.
- Runs on Link to publisher (the notice counts editor gurus, editors added, links made and contributor-only gurus
  skipped), when a Publication Setup record is made or linked from the registry, when staff make a guru an editor in the
  console (role change, Manage gurus, Quick add, a guru save), and nightly in `ispy.sync-publication-setup` (counts in
  its log). A guru save touches only that guru's editors and links. Writes go through the organization's tenant
  transaction (`withOrgContext` with a 30 s timeout; brand passes in chunks of 50 gurus), audited
  `pubsetup.editor.created`, `pubsetup.editor.guru_linked`, `pubsetup.editor.moved` and `pubsetup.editor.linked`
  (organization) and `ispy.publication.setup_editors_added` (platform). Brain notes are refreshed once per editor and
  record and brand websites once per brand, at the end of a run. A run with nothing new writes and audits nothing.
- The wiki lists editors, not contributors: a Setup editor linked to a contributor-only guru is not shown there.

These `auto` links follow Publication Setup (`releaseEditorGuruLinks` in `setup-sync.ts`): when an editor is unlinked
from a record, its role changes (lead / co-editor ↔ contributor, analyst, guest), or it is archived or restored, the
guru's `auto` link to that record's registry publication takes the best role among the organization's live editors
linked to the same guru (lead / co-editor → editor, else contributor). With no such editor left, the link is removed,
or kept as a contributor when the guru has a list of that publication (its mail still names it). A `staff` link is
never touched; missing links are made by the editor link above. Audited `ispy.guru.publications_released` (platform,
`ispy_guru`, metadata removed / downgraded / upgraded) and `pubsetup.editor.guru_links_updated` (organization,
`pubsetup_editor`).

**The guru owns the name.** Renaming a guru on its profile (`editGuru`) renames every Publication Setup editor linked to
it (first 120 characters; the slug is kept), audited `pubsetup.editor.renamed` on the editor's organization, and its
Brain note and the brand's websites are refreshed. Removing a guru (bulk remove) clears `pubsetup_editors.ispy_guru_id`
on its editors (audited `pubsetup.editor.guru_unlinked`); Undo links them again where still unlinked.

**Restoring an archived Publication Setup record** pushes the registry to it (`pushRegistryToSetup`), so a name or code
changed in the registry while it was archived reaches the record; the restore notice shows any warning.

**Provisioning.** A new or imported Publication Setup record is added to the registry (`provisionIspyPublication` in
`features/ispy/provision.ts`, and the 14-day catch-up) for a finance or health brand, an organization with the Intel
app, or an organization linked to a live registry publisher, whatever its niche.

The Brain notes Publication Setup writes for publications and editors carry the registry id they are linked to
(`Publications registry: publication <id>` / `guru <id>`, and `registry` in the facts JSON), so the Brain can join them.

Code: `apps/web/src/features/ispy/setup-sync.ts`.

## Publishing schedules and the Editorial planner

- **Item types, a fixed list** (`modules/editorial/categories.ts`): three schedule categories, `issue` "Issue",
  `update` "Update", `livestream` "Livestream", plus `promo_launch` "Promo Launch" (an item type only: no schedule,
  never fills an Editorial Calendar (planner) slot). A calendar item's type is `calendar_issues.issue_type`: one of these keys (NOT NULL,
  default `issue`, CHECK in the database). It is not a per-brand option list.
- **Content restrictions** (who an item's content is for): one list per brand, `calendar_content_restrictions`
  (organization table, tenant row-level security; `brand_id` → `brands` ON DELETE CASCADE, name unique per brand,
  `sort_order`, soft delete `deleted_at`), edited in Settings → Calendar → Content restrictions. Every brand starts
  with "Unlimited" and "Pro" (the migration seeds existing brands; every brand create seeds a new one with
  `seedContentRestrictions`; a brand with no list is seeded on first read as a fallback, audited
  `calendar.restriction.seeded`). Items that change brand keep their restrictions by name: a Publication Setup
  record move re-points links to the target brand's entry of the same name (made when missing), and a brand fold
  merges entries by name onto the kept brand or moves them (the fold registers the table, so it never blocks). An item's restrictions are rows of `calendar_issue_restrictions` (`issue_id`, `restriction_id`,
  `organization_id`; primary key (issue, restriction); tenant row-level security; same-organization foreign keys to
  `calendar_issues` and `calendar_content_restrictions`, ON DELETE CASCADE). Names are read from the list, never
  copied; a removed entry stays linked to the items that had it. Typed or agent-sent names resolve to an entry (name
  or id, case ignored); unknown names are refused, never created.
- A publication's **publishing schedules** are part of its one Publication Setup record: up to one per category,
  each optional, in `calendar_publications.publishing_schedule` (JSON `{ "issue": {…}, "update": {…},
  "livestream": {…} }`, only the categories that have one; an older single schedule reads as the Issue schedule) and
  one usual writer for the publication, `schedule_writer_id` → `pubsetup_editors` (ON DELETE SET NULL).
  `calendar_publications.frequency` is a cache of the **Issue** schedule's plain word, recomputed when the Issue
  schedule is saved (the schedule sits on the same row); before a schedule is set it holds the old free text.
- **Editorial Calendar (planner) open slots are never stored.** They are computed per category from the schedules and the market holiday
  calendar (`modules/editorial/schedule.ts`, `packages/market/src/holidays.ts`) and matched to `calendar_issues` by
  publication code, mail date **and type**: a slot is filled only by an item of its own category. Planning a slot
  creates an ordinary `calendar_issues` row of that type.
- `editorial_schedule_skips` (organization table, tenant row-level security): one row per publication, category and
  date someone chose not to publish (`calendar_publication_id` → `calendar_publications` ON DELETE CASCADE,
  `category` issue/update/livestream with a CHECK, unique per publication, category and date, reason, created by).
  Undo deletes the row.
- **The schedule feed (every schedule is on the Calendar).** Every schedule with slots has them, up to its plan-ahead
  horizon (Indefinite: a rolling window that never ends, `horizonEnd`), as real `calendar_issues` rows (a stored
  `addToCalendar` from the old opt-in switch is ignored), linked by id to the slot: `schedule_publication_id` → `calendar_publications` (ON
  DELETE SET NULL), `schedule_category`, `schedule_date` (all three or none, CHECK), one live row per slot (partial
  unique index `calendar_issues_schedule_slot_key` where linked and not deleted). The title ("<Publication> —
  <Category>"), writer and code are written from the publication and recomputed while nobody has changed the item. The
  writer is linked by id: the usual writer's registry guru (`guru_id`, its `ispy_guru_id` or an exact name/alias
  match, as a person's save resolves it); the `writer` text only when there is no guru. `schedule_touched_at` is set by a database trigger when a person changes a linked
  item (anything but bookkeeping columns and `publication_code`, which only system renames change); the feed (`features/calendar/schedule-feed.ts`, which sets
  `app.schedule_feed = 'on'` in its transaction, as do registry guru merges and removals and list rewrites:
  `features/calendar/system-write.ts`) never moves or removes a touched item: when its date leaves the
  schedule it is unlinked and `off_schedule_at` set ("No longer on the schedule"). A person removing a linked item
  (soft delete) makes the same trigger insert an `editorial_schedule_skips` row for its slot; restoring it while the
  slot is free deletes that skip and keeps the link, otherwise it comes back unlinked. Items the feed removes are
  hard-deleted (only untouched ones, checked in the same statement, so a person's edit at the same moment wins). When
  a publication is deleted, ON DELETE SET NULL clears the key and the trigger clears the category and date with it.
  A person's content restriction change (`writeIssueRestrictions`, same transaction) sets `schedule_touched_at` too;
  restriction moves between brands (`restriction-moves.ts`) do not. A touched item whose `mail_date` is no longer its
  `schedule_date` (a person moved it) is unlinked and its slot refilled. An item with a `calendar_send_stats` row is
  treated as touched (the stats cascade with the item). Linked items fill their slots like any item, so nothing shows
  twice, and are left out of Needs linking (an unmatched usual writer is fixed on the Publication Setup editor).

## Calendar promos link Publication Setup by id

The Editorial calendar's own promos (`calendar_promos`, separate from the universal `promos` record) link their
publication and editors to Publication Setup by id:

- **Publication:** `calendar_promos.calendar_publication_id` → `calendar_publications` (ON DELETE SET NULL).
  `calendar_promos.product` is a cache of the linked record's code (the id sits beside it; it is rewritten on save
  and re-pointed when a pub code changes). Readers show the record's code and name, not the cache.
- **Editors:** `calendar_promo_editors` (promo id, `pubsetup_editors` id, sort order; organization table with tenant
  row-level security). Names are read from the editor records.
- **Legacy text:** a promo with no publication link keeps its typed `product`; names in `calendar_promos.gurus` are
  only the ones that matched no editor. Both are shown "(not linked)" and are input only: they are never turned
  into records. The migration linked exact, unique matches (code in the same organization and brand, editor name
  ignoring case) and left the rest as text.
- The promo forms pick from the brand's Publication Setup records and editors; the server accepts only those ids.

Code: `apps/web/src/features/calendar/promos.ts`, `modules/editorial/promos.ts` (`resolvePromoLinks`,
`pickPromoLinks`), `modules/editorial/README.md`.

## Calendar events and issues

Calendar events and issues link the Publications registry by id, limited to the organization's own records (the
publications of its linked publishers in the brand, the gurus under those publishers or on those publications, the
lists of those publications; `features/calendar/registry-links.ts` `loadCalendarRegistry`):

- **Event publication:** `calendar_events.publication_id` → `ispy_publications` (optional; ON DELETE SET NULL). A
  repeating series keeps it in its profile like the other shared fields.
- **Event hosts:** `calendar_event_gurus` (event, `ispy_gurus` id, order; organization table with tenant row-level
  security, tied to its event's organization by a composite key). `calendar_events.hosts` keeps only guest hosts who
  are not registry gurus.
- **Issue publication:** unchanged: `calendar_issues.publication_code` names its Publication Setup record (kept in
  step when a code changes, `setup-sync.ts` `repointPubCode`); the registry publication is the one linked to that
  record (`ispy_publications.linked_calendar_publication_id`).
- **Issue guru:** `calendar_issues.guru_id` → `ispy_gurus` (ON DELETE SET NULL). `calendar_issues.writer` keeps only a
  writer who is not a guru.
- **Issue list:** `calendar_issues.list_id` → `ispy_lists` (ON DELETE SET NULL), a list of the issue's registry
  publication. Changing the issue's publication clears it, and so does a list moving to another publication or being
  retired (`features/calendar/issue-lists.ts`).
- **Typed text is input:** a guest host or writer naming exactly one of the organization's gurus (name or alias)
  becomes the link on save. Text that names no guru, or several, stays as typed and goes on **Settings → Calendar →
  Needs linking** until an editor picks the record or keeps the text (`links_reviewed_at`; changed text goes back
  on the list). Issues whose code is none of the brand's Publication Setup publications are listed there too, until an
  editor links a publication or ignores that code (`calendar_issues.ignored_publication_code`). Nothing creates a
  registry record from this text.
- **Registry upkeep:** guru, publication and list merges repoint these links (`features/ispy/merge.ts`); removing a
  publication or guru clears them and Undo restores them (`features/publications/bulk.ts`); removing a list clears
  `list_id`.
- Migration `20261206110000_calendar_registry_links` linked the exact, unique host and writer matches and left the rest
  as text for the review list.

Code: `apps/web/src/features/calendar/registry-links.ts`, `registry-links-core.ts`, `needs-linking.ts`,
`modules/editorial/README.md`.

## Guru roles and auto-mapping

**Two roles.** A guru's link to a publication (`ispy_guru_publications`) has a `role`: **editor** (the publication's
main guru, who writes it) or **contributor** (support staff who sometimes appear in its emails). Nothing else is
stored (a CHECK constraint); the default is contributor. Text roles are normalized: lead, co-editor, editor,
editor-in-chief → editor; contributor, analyst, guest and anything else → contributor
(`features/publications/guru-roles.ts`). Publication Setup keeps its own finer roles (`pubsetup_publication_editors.role`);
its lead and co-editor become editor when the Setup sync links the editor's guru to the registry publication.

- **Contributors never count as gurus.** They are support staff kept only to attribute emails. A guru with links and
  no editor link is **contributor-only**: it has no Brain note (a note it had is removed) and no bio box. Every count
  and list in console → Publications counts editors only: the Gurus column of the Publishers and Brands
  directories (a publisher also counts its own gurus that are not contributor-only), the Gurus directory and its
  total (contributor-only gurus are shown only with **Show email-only contributors**), a guru's publication count
  (publications it edits), and the Brain notes (publisher and brand notes list their editors; a publication note its
  editors; a guru note the publications it edits). Profiles fold contributors under one line: **Email-only
  contributors (N)** on a publication, **Email-only contributor on (N)** on a guru. The links are kept (nothing is
  deleted); they still attribute emails and can be made editor. Removed (ignored) gurus are not counted or listed
  either. Code: `countsAsGuru` in `features/publications/guru-roles.ts`, `records.ts`, `brain-notes.ts`.
- Each link records who set it (`source`): `auto` (imports, mailing lists, Publication Setup, the auto-map job) or
  `staff` (a person in the console: Manage gurus, or **Make editor / Make contributor** on a profile, audited
  `ispy.guru.role_changed`). No job changes a `staff` link.
- **One publisher per guru.** `ispy_gurus.publisher_id` is the guru's one publisher. `publisher_source` says who set it:
  null (set before this existed and never saved by a person), `staff`, `auto` or `curated`. The migration marked `staff` every guru a person saved before (an `ispy.guru.created` / `ispy.guru.updated` audit other than a profile rename), whether the publisher was set or cleared. A person who picks or clears the publisher in Manage
  gurus sets `staff`. `auto` / `curated` show **Publisher set by mapping: check** on the profile until a person confirms
  it (`ispy.guru.publisher_confirmed`), which makes it `staff`. The old `secondary_publisher_ids` column is a leftover:
  nothing reads or writes it (not the registry index, the directories, guru menus, editor linking, merges or the
  legacy import). The column stays (no destructive migration).

**The job `publications.auto-map`** (manual only, from Usage → Jobs or MCP `run_job`; `dryRun` decides everything and
writes nothing) maps what the data makes clear and lists the rest. Code: `features/publications/auto-map-core.ts`
(rules, pure) and `auto-map.ts` (database).

1. **Roles first.** An `auto` contributor link becomes editor when: the publication's Publication Setup record lists
   the guru (`pubsetup_editors.ispy_guru_id`) as lead or co-editor; the guru's full name (or a two-word alias) is in
   the publication's name or an alias ("Ian King's Profits Reserve"), or its distinctive surname is the name's first
   word or in the possessive ("The Skousen Report", not "Green Energy Report"; a surname that is a common word or
   that another guru on the publication shares never counts alone); or it is the publication's only guru. Never
   downgraded.
2. **Guru publisher** (only when `publisher_id` is empty, the guru is not ignored, and `publisher_source` is not
   `staff`): one publisher per guru, always. Links to one publisher's publications → that publisher (even a single
   link). Several → the publisher with the most links, an editor link counting as 2 and a contributor link as 1; no
   majority is needed (weights 3 / 2 / 2 → the 3). It goes to review only on a true tie at the top (equal weights) or
   when the leader has fewer than 2 links (one editor link that outweighs one contributor link elsewhere is not
   enough). `decidePublisher` in `auto-map-core.ts`.
3. **Curated** (`features/publications/curated-gurus.json`: well-known editors and their one publisher): a guru still
   without a publisher, found by name or alias in the same feed, takes the curated publisher when that publisher exists
   in the registry (by name) and the guru's links are not a majority (more than half the weight) for another publisher.
   When the links already decide, they win (counted as "curated overruled").
4. **Pub code** (only when `code` is empty): the one distinct editorial pub code across the publication's lists
   (normalized, upper-case letters and digits), when no other publication of the same publisher has it or would take
   it in the same run. Publications linked to Publication Setup are left to the Setup sync (set the code there).
5. **Pub code from Reporting** (only when `code` is empty and rule 4 set none): the one item code of the Reporting
   products whose affiliate is the publication's publisher and whose item name is its name or an alias ("Reporting
   products" above), when no other publication of the publisher has it or would take it, its lists' code (rule 4) does
   not disagree, and its Publication Setup record, if it has one, has no other code. A product whose item code is
   another publication's code never gives this one a code. A Publication Setup record linked to the publication takes
   the new code through the Setup sync (`pushRegistryToSetup`). Audited as `ispy.publication.code_mapped` with reason
   `reporting_product` and the sales-row count.
6. **Funnel from Reporting** (only when `funnel` is empty): front-end or back-end when strictly more than half of the
   matched Reporting sales rows that say one (`pub_type` FRONTEND / BACKEND) say it. Promos linked to the publication
   take the new type. Audited as `ispy.publication.funnel_mapped` (reason `reporting_pub_type`, the row counts).

The job reports codes set from lists and from Reporting, funnels set, and the review counts; its log names the
Reporting affiliates that match no publisher. Every write is conditional (still empty / still an `auto` contributor), so a person's change made meanwhile wins and a
second run changes nothing. Each change is audited on the platform (`ispy.guru.publisher_mapped` and
`ispy.guru.role_mapped` on `ispy_guru`, `ispy.publication.code_mapped` on `ispy_publication`, with the reason and
evidence) plus a run summary (`publications.auto_map.run`, target `job` / `publications.auto-map`). The first 40 changed records get their Brain notes
rewritten right away; `publications.brain-sync` does the rest that night.

**Needs mapping.** Console → Publications → Gurus / Publications → **Needs mapping** (`?unmapped=1`) runs the same rules
on the live data and lists what they leave: gurus with a tie, too few links, no links, a contradicted or unknown curated
suggestion (with the suggestion, the links per publisher and the guru's lists), gurus whose publisher was set by mapping
and is not confirmed yet, and publications with no code (no list code, several, a clash, lists and Reporting
disagreeing, Reporting using several codes, or a Publication Setup record with another code), with the codes and
sales rows Reporting has for them. The Publications tab also lists **Reporting affiliates with no publisher** (with a
suggestion and their sales rows: add the name to the right publisher's **Also called**) and **Reporting products with
no publication** under a known publisher (no publication has their code or name, or several do).

## One brand record

A brand that belongs to a PubCommand organization is **one record with one id**. Its two rows share that id:

- the **registry row** (`ispy_brands`): its publisher, its other names (aliases), its publications; edited in console → **Publications**;
- the **organization row** (`brands`): what the organization's apps hang off (Publication Setup, the brand's Brain, editors, issues, forms, websites…); its tenant settings are edited in organization Settings → Brands.

Rules:

- `ispy_brands.linked_brand_id` equals the row's own `id` for every brand of an organization, and a unique index allows one live registry brand per organization brand (migration `20261202230000_one_brand_record`, which gave every existing linked registry brand its organization brand's id).
- New pairs are made with the shared id (`ensureIspyBrand`, `ensureOrgBrandForRegistryBrand`). Linking an existing registry brand to an existing organization brand gives the registry row the organization brand's id (`reidentifyBrand`): its publications follow, its Brain note key and remembered choices are renamed, and `ispy.brand.id_changed` { from } is audited. The audit log is append-only, so readers map old ids through those rows (`brandIdRedirects`: merge pointers in the promo registry index, and an old brand page link redirects).
- Renaming either side renames the other (the old name becomes an alias). Settings → Brands and the platform AI agent's brand tools both go through the same hooks (`onOrgBrandCreated` / `Renamed` / `Deleted`).
- **Folding** a brand of an organization into another brand of the same organization (console → Publications, a brand's page) moves its Publication Setup records with their issues, send-stat lists, calendar promos, testimonials and Track Record service; moves its Brain notes, editors and Master Brain copies; and then removes both rows. If the organization brand still has its own data (forms, websites, promos, members limited to it…), the fold is refused and the message lists what is left. Set-up rows made with the brand (its workspace, branding, categories, settings) go with it.
- Brands of publishers that are not on PubCommand (competitors, affiliates) are registry rows only.
- The nightly `ispy.sync-publication-setup` job puts any pair that drifted back on one id (`unifyBrandIds`) and logs pairs it can't fix and names that differ (`brandDrift`).

## Record profiles, Link to publisher and Brain notes

**Profiles.** Console → Publications has a directory and a profile page for each kind of record: Publishers
(`/publications`, `/publications/publishers/<id>`), Brands (`/publications/brands/<id>`), Publications
(`/publications/publications/<id>`) and Gurus (`/publications/gurus/<id>`). Directories show every feed by default and
filter by search (name, alias, code), feed, publisher, type and "linked to an organization". Rows show a record's feed
under its name, not its aliases (aliases are on the profile and still match the search). The Publications directory's
**Editor** column is the publication's main editor, read from the guru record by id: the guru its Publication Setup
record names as lead editor (`pubsetup_publication_editors.role = lead`, via `pubsetup_editors.ispy_guru_id`), else an
editor-role guru (by name); contributors never count (not even a lead linked as contributor), so "—" when no
editor-role guru is linked (`mainEditorId` in
`features/publications/records-core.ts`). A profile shows the
record, its relations (publisher → brands → publications → lists; gurus), the linked organization, the Publication
Setup (wiki) details, the newest 20 emails iSpy captured and the newest 20 promos (with the Promo Model's results tier
and prediction band, never money), with counts. The directories' counts are cached for five minutes and dropped on
every registry write. A guru's emails are the mail on its lists (`ispy_guru_lists`) plus mail
of the last 90 days whose `ispy_emails.gurus` names it (name or alias), counted up to 10,000.

**Quick add.** Each directory has **+ Add publisher / brand / publication / guru**: a small form with the essential
fields (publisher: name, type, feed, linked organization; brand: name, publisher; publication: name, publisher, brand,
pub code, funnel, editor; guru: name, its one publisher, the publications it edits). Before creating, it looks for a
record with the same name or alias (`normalizeName`): publishers in every feed, brands and publications within their
publisher, gurus within their feed (removed ones included). A match is never duplicated: the page shows "Already
exists" with a link. Manage's create forms (Manage publishers, the Publications group and publisher forms, brands,
Manage gurus) run the same check (`quick-add.ts#duplicateError`, over the name and any aliases typed) and come back
with an error naming the existing record; editing an existing record does not. A publication is saved by `saveRegistryPublication` (`features/ispy/registry-save.ts`, the same
code as Manage: per-publisher pub code uniqueness, the Publication Setup sync); a publisher with an organization goes
through Link to publisher; an editor link is a staff link, and a guru without a publisher takes the publication's.
Audited (`ispy.<type>.created`, `ispy.guru.linked`, metadata `via: quick_add`), the registry cache cleared and the
Brain notes scheduled; the page then opens the new record. Code: `features/publications/quick-add.ts`.

**Removing records (one or many).** Tick rows in a directory (or **Select all on this page**) and **Remove N
selected**, then confirm; Manage's **Remove** on a publication runs the same code (`bulkRemove` with one id; the
publication part is `removePublicationInTx` in `features/ispy/merge.ts`). Never a hard delete of a record or a
cascade: publications, brands and publishers are soft-deleted (`deleted_at`; a publication's inboxes are retired and
the ones that never received mail deleted; a brand's publications lose the brand), gurus are ignored (`is_ignored`).
A publisher is removed only when nothing live is under it (brands, publications, lists, gurus, publishers in its
group: "remove or move its publications first") and it is not linked to an organization; otherwise it is skipped
with the reason. A link to an organization that no longer exists (purged) counts as no link and is cleared. Promos linked to a removed publication, publisher or guru keep their row; the link clears
(`publication_ref_id` / `publisher_ref_id` null, the `promo_gurus` row deleted) and so does `registry_link_source`,
their type is recomputed, and the link job re-matches their text after the response (another record may fit;
otherwise a review row opens in Unlinked promo fields). A removal that would clear more than 2,000 promo links on one
record, or 5,000 in all, is refused ("remove fewer at a time"), so Undo is never incomplete. Each record is audited on
the platform (`ispy.<type>.removed`, with the batch id and everything cleared), each affected promo on its
organization (`promo.registry_unlinked`, up to 500 per batch); the caches are cleared and the Brain notes of the first
40 records are rewritten (removed records lose their note; the nightly sync does the rest). **Undo** (in the success
notice) restores the same ids from the batch's audits (un-delete / un-ignore, the cleared links and their link source
put back where still empty, retired inboxes reopened), audited `ispy.<type>.restored`: only by the person who removed
them, within 12 hours, once. A record whose pub code or name (or alias) a live record of the same publisher (a guru:
feed; a publisher: anywhere) now has, or whose publisher was removed, is not restored: it is skipped with the reason
("XAI now belongs to …", audited `ispy.<type>.restored_skipped`), so Undo never makes a duplicate or a code clash.
Permission: platform.ispy.manage, as Manage. Code: `features/publications/bulk.ts`.

**Merging duplicates.** Tick two or more rows in a directory (or in iSpy → **Lists** for lists) and **Merge N…**: a
popup lists them with their facts and counts, suggests the one to keep (linked to an organization, a PubCommand brand
or a Publication Setup record, then the most promos and emails), shows what moves and the names it gains, and merges
the others into it one at a time, stopping at the first that fails. The duplicate's name and aliases become the
keeper's aliases (a list's synonyms); a pub code is never an alias: the keeper keeps its code (or takes the first
merged one's when it has none and it is free in its publisher) and the others are reported. Refused: publishers linked
to different organizations (and a linked publisher must be the keeper), a group with a publisher, brands of different
publishers or of different PubCommand brands, publications or lists linked to different Publication Setup records (publications also: different organizations or PubCommand brands),
and any records of different feeds (FinPub, Health; a publication or list counts its publisher's feed). Manage's pairwise merges (`mergePublications`, `mergePublishers`) and the AI agent's `registry_merge_publishers` (dry run and merge) apply the same refusals (`mergeRefusal` in `merge-records.ts`) inside their transaction. A keeper linked to the same organization as the duplicate may be kept. The rules run again inside each merge's transaction on the live rows, so a stale preview never merges. Publications under different publishers and lists of different publications need an explicit
tick (their mail, lists and promos move to the keeper's publisher / publication). When brands fold (a brand merge, or a publisher merge whose brand has a twin at the keeper), the keeper brand's
publications take its PubCommand brand and that brand's organization (`linkBrandPublications`), as a brand save does. A guru's links move with editor over
contributor on a conflict, its promo links and list links move (a link the keeper has is kept), Publication Setup
editors linked to it link to the keeper, the keeper keeps its publisher (or takes the duplicate's) and gains the duplicate's primary gurus and secondary-voice flag. A publication merged across publishers takes its mail's promo sightings and type fixes to the keeper's publisher. Never a hard
delete and no Undo: the duplicate is soft-deleted (a guru ignored). Each merged record is audited
(`ispy.<type>.merged`, target the merged record, metadata `into` and what moved; Manage and the AI agent's publisher merge audit the same way), the caches are cleared and the Brain
notes rewritten. Permission: platform.ispy.manage. Code: `features/publications/merge-records.ts`, the merges in
`features/ispy/merge.ts`.

**Edits on a profile write to the owner.** Identity (name, aliases, pub code, funnel, publisher type, sending
domains, the linked PubCommand brand) is saved on the registry row. A publication's Publication Setup details
(tagline, descriptions, status, positioning, audience, website and sign-up links, offers) and a guru's
editor bio (title, bios, specialties) are saved through Publication Setup's own save (`features/pubsetup/records.ts`),
so the organization's wiki changes with them and the registry ↔ Setup sync runs; the page says "Edited here updates
<organization>'s wiki too". Every edit is audited on the platform and on the record's organization. Moving a
publication to another publisher and editing lists stay on **Manage** (merging is also there, pairwise). Code: `apps/web/src/features/publications/`
(`records.ts` reads, `edit.ts` edits).

**Link to publisher.** Console → Organizations → an organization → **Publisher** links the organization to one
registry publisher (`ispy_publishers.linked_organization_id`), or creates a new publisher with its name. One publisher
per organization and one organization per publisher: linking unlinks any other publisher of that organization, and a
publisher already linked to another organization cannot be picked. Linking brings the organization's records in right
away, whatever its niche and whether or not it has iSpy: every brand becomes a registry brand of that publisher, and
every Publication Setup record (except deleted ones and ones staff removed from the registry) becomes a registry
publication linked to it, found or made with the registry's usual matching (no duplicates). Publications already
under another publisher move across, with their promos' publisher. Linking again re-syncs and changes nothing else.
Promos of the publisher's publications are given that publisher on every run (so a run cut short is repaired by the
next). A registry brand linked to the organization's brand that sits under another publisher moves to this one; that
publisher's publications that stay behind lose the brand (a publication's brand is always one of its own publisher's).
**Purging an organization** keeps the registry records and clears their links to it in the same transaction:
`ispy_publishers.linked_organization_id` / `linked_brand_id`, `ispy_brands.linked_brand_id`, `ispy_publications`
`linked_organization_id` / `linked_brand_id` / `linked_calendar_publication_id` and `ispy_lists.linked_calendar_publication_id`
(counts in the `org.purged` audit, `registryLinksCleared`; `packages/db/src/lifecycle.ts`). Audited as `organization.publisher_linked` / `organization.publisher_unlinked` (`organization`) on the platform
and the organization, plus `ispy.publisher.created` for a publisher it creates and `ispy.publisher.unlinked` for each
publisher it lets go. A linked publisher cannot be retyped as a group or an affiliate. **Unlink sticks**: it is
remembered (`ispy_settings` key `org-unlinked:<orgId>`), so syncs and Publication Setup saves neither re-link the
organization to a publisher with its name nor create one, until staff link it again. The publisher's profile shows the linked organization, and the organization's page its publisher.
Code: `features/publications/link.ts`.

**Brain notes.** Every registry record has one Master Brain note, keyed by its id: `registry:<type>:<id>` (type
`publisher`, `brand`, `publication` or `guru`; folder `Publications/<type>s`; also its `originSourceRef`). It holds the
identity, the relations with their registry ids, the Publication Setup details or editor bio, and counts of emails
and promos; never email addresses, social links or staff notes. After every audited registry change (the registry save actions, profile
edits, merges, Link to publisher) the record's note and its direct parents' (a publication's publisher and brand, a
brand's or guru's publisher, a publisher's group) are rewritten; wider changes reach the other notes through the
nightly job `publications.brain-sync`, which rewrites every note that changed and removes notes of records that are
gone. Notes carry counts only (no recent lists are read). A note staff edited or deleted in the Master Brain is never
rewritten or brought back (counted as skipped). The profile's **Brain note** button opens it. The per-feed map note
(`ispy:registry:<feed>`) stays. Code: `features/publications/brain-notes.ts`.


### Registry brands reach their organization (`features/publications/org-brand.ts`)

Linking a publisher copies the organization's brands into the registry (`ensureIspyBrand`). The other direction: a
registry brand under a publisher linked to an organization (not a group or affiliate) is a brand of that organization.
`ensureOrgBrandForRegistryBrand` links the organization's brand with the same name or alias (never a second brand; left
alone when another registry brand already holds it), otherwise makes one with its General workspace (niche of the
organization's other brands, else from the publisher's feed), sets `ispy_brands.linked_brand_id` and gives the brand's
publications the brand and organization. Audited on the organization (`brand.created`, via `registry`) and the platform
(`ispy.brand.linked`). It runs on quick add, Manage → save brand, saving a publisher with an organization, Link to
publisher, and nightly in `ispy.sync-publication-setup` (`syncRegistryBrandsToOrganizations`), which picks up brands added
before. Idempotent.

Both directions stay in step (`org-brand.ts`):

- **Settings → Brands → Add**: under the organization's publisher (never a new one) the brand gets its registry brand
  (`onOrgBrandCreated` → `ensureIspyBrand`). **Rename**: the registry brand takes the name, the old one becomes an alias
  (`onOrgBrandRenamed`); a console rename (Edit brand, Manage) renames the organization brand (`renameOrgBrandOf`), and
  Edit brand keeps the old name as an alias. **Remove**: before the brand (and its Publication Setup records) is deleted,
  registry links to them are cleared (`onOrgBrandDeleting`).
- **Every link change** goes through `applyRegistryBrandLink`: the brand's publications carry the brand and
  organization; a link is refused while the brand's publications have Publication Setup records in another brand.
- **Unlinks are remembered** (`ispy_settings` `brand-unlinked:<ispyBrandId>`, set by a staff unlink or a Settings
  remove, cleared by a staff link): neither automatic link (registry → organization, nor `ensureIspyBrand`'s
  organization → registry name match) re-links those brands.
- **The PubCommand brand must belong to the publisher's organization**; a brand moved to another organization's publisher
  must be unlinked first (the save rolls back). A console rename renames the organization brand only when the registry
  name changed (linking never renames it); Manage and Edit brand keep the old name as an alias.
- **Removing** a registry brand linked to an organization brand is refused (bulk remove, Manage), like a linked publisher.
- **A publisher form** (Manage, iSpy console) that changes the publisher's organization goes through
  `linkOrganizationToPublisher` / `unlinkOrganizationPublisher` (`applyPublisherOrganization`), never a bare column write,
  keeping the type picked in the form (`keepType`); an organization already linked to another publisher is refused;
  a publisher linked to an organization cannot be a group or an affiliate.

### Linking brings the publisher's publications into Publication Setup

`linkOrganizationToPublisher` (Link to publisher, Link and sync, a publisher form that changes its organization) also
gives every live registry publication of the publisher with no Publication Setup record one (`ensureSetupRecord`,
reason `organization_link`), whatever its age; the nightly catch-up still only looks at the last 14 days. A publication
needs a pub code and a brand (its own, or the organization's only brand); the others are listed in the result
(`setupRecords.skipped`, with the reason) and in the notice. Audited in the link's metadata (`setupRecordsCreated`,
`setupRecordsLinked`, `setupRecordsSkipped`).

## Content Aggregator: feeds link, the Content Library stays apart

- A feed (`aggregator_feeds`) belongs to one organization and brand and links its owner by user id. Shares store the
  invitee's email, like Research Extractor shares.
- Sources (`aggregator_sources`) are one record per website or X account per organization. Feeds link them through
  `aggregator_feed_sources` (tracked, suggested or muted, and the Learn voice flag) and never copy the name.
- Articles keep their source by id. Data types are per feed; a merged type points at the one it was merged into.
- A Research Extractor project started from a feed stores `feed_id` (a composite organization foreign key, so it can
  never point at another organization's feed). Promo projects link their promo project record by id
  (`promo_project_id`); Editorial projects have none.
- The Content Library (`content_library_notes`) is platform-only and has no organization, brand or publication
  columns on purpose: it is not attributed to any business. `origin_ref` is a one-way hash used only to avoid
  duplicates. A note taken back (its article removed from every feed, or for a voice note, its source muted or Learn voice
  turned off everywhere) keeps its row with `deleted_at` set.

