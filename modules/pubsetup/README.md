# Publication Setup

Route `/settings/publication-setup` (module id and slug `pubsetup`; `/pubsetup` redirects). **Admins only.**

The one place a publisher records each publication, its editors and its branding. Every other app reads it; the Brain learns from it; the wiki only displays it.

**Dedicated list code.** Each publication has an optional Dedicated list code (Basics, next to Code): the code its dedicated (sponsored) sends use, e.g. WARD. iSpy matches its lists on it as well as on the pub code.

**iSpy on the Wiki page.** A publication's Wiki page (`/wiki/publications/<code>`) always shows one **Inbox** box to everyone who can read the Wiki. It fills from the iSpy publications and lists linked to the record (Admin → iSpy → Publications): first the publication's own signup addresses (its MachineMail inboxes and its lists'), each with what it is for, status and last email date, or a note that it has none yet; then its latest 10 emails of every type, each labelled with its type (Editorial, Promo, Internal lift, External lift, Welcome, Other), with list and date. Emails link to iSpy and "See all in iSpy" shows for members with iSpy. Providers and headers are never shown.

A publication's wiki page shows its **Promos**: Promo Analyzer promos linked to it by id (the promo's registry
publication, `promos.publication_ref_id`, is the Publications registry record whose `linked_calendar_publication_id` is
this record and is not removed), plus promos with no registry publication whose old product text names the publication
(`matchPublication()`; a promo linked to another publication never shows here, whatever its old text says), plus the video promos (VidRipper, iSpy Videos) whose publisher was set to an internal publisher with this brand and publication (see `modules/intel/README.md`).

## Access

- One permission, `pubsetup.manage`, given to the `owner` and `admin` roles (migration `20261117070000_pubsetup_publications_editors`, and new orgs through the registry). There is deliberately no read tier.
- `canManagePublications()` (`access.ts`) = plan entitles `pubsetup` **and** `can(…, "pubsetup.manage")`. Every page, action and route calls it (`features/pubsetup/guard.ts`).
- Other apps read publications through `apps/web/src/features/pubsetup/read.ts` under **their own** permission checks.

## AI agents

AI agents can manage publications and gurus (editors / experts) through the MCP tools
`publication_fields`, `list_publications`, `get_publication`, `create_publication`,
`update_publication`, `archive_publication`, `list_gurus`, `get_guru`, `create_guru`,
`update_guru`, `link_guru` and `unlink_guru` (`apps/web/src/features/agents/publication-tools.ts`).
An organization agent needs the same right as a person (`pubsetup.manage`) in the brand. A
platform agent works in any organization, and changes need its "Can make admin changes" switch.
Saves use the same rules as the settings pages (`apps/web/src/features/pubsetup/records.ts`:
required fields, unique codes and URL names, category checks, issue codes following a code
change, audit entries, Brain and website refresh). A guru's photo can come from `photo_url`:
PubCommand downloads it (public https addresses only; private and internal networks are refused,
redirects re-checked; PNG, JPG, GIF, WebP or SVG recognized by their bytes; up to 3 MB) and keeps
a copy (`features/agents/remote-image.ts`). Publication logos and covers are set on the settings
pages. The tools never reach another organization's records: every read and write goes through
the agent's own organization and brands (tested in `features/agents/org-registry-tools.test.ts`).

With the same right (`pubsetup.manage`), an organization agent can also manage its organization's
own publications in the Publications registry (name, aliases, pub code, funnel) and their mailing
lists, and read their list sizes (`pub_sizes`, with `performance.read`):
`apps/web/src/features/agents/org-registry-tools.ts`, described in `docs/AI-AGENTS.md`. A
publication belongs to the organization when its registry publisher is linked to it. No delete,
archive or merge; another organization's records are refused.

## Data (models in `packages/db/prisma/schema/pubsetup.prisma`)

| Table | What |
| --- | --- |
| `calendar_publications` (model `CalendarPublication`) | Publications. The Calendar's table, moved here unchanged and extended with Publication Setup columns. |
| `pubsetup_editors` (`PubEditor`) | Editors / experts, photo as bytes. `ispy_guru_id` links the registry guru the editor is (found by name or alias; never created from the name). Registry editor gurus of the organization's publisher are brought in as editors automatically (below). |
| `pubsetup_publication_editors` (`PubPublicationEditor`) | Who writes which publication, with a role (`lead`, `co-editor`, `contributor`, `analyst`, `guest`). In the Publications registry these become two roles: lead and co-editor are **Editor**, the rest **Contributor** (`docs/DATA-MODEL.md`). Cascades with either side. |
| `pubsetup_brand_branding` (`PubBrandBranding`) | One row per brand: branding defaults publications inherit. |
| `calendar_publications.sms_*` | The publication's own SMS signup account (Integrations tab): `sms_enabled`, API address, system (e.g. `iterablev2`), default list code(s), source code, campaign name, and consent defaults (company, program, privacy and terms links). Funnel SMS forms point at the publication (`funnel_sms_forms.publication_id`). See `modules/funnels/README.md` → SMS forms. |
| `pubsetup_categories` (`PubCategory`) | A brand's publication categories (name, order). `calendar_publications.category_id` points at one (`ON DELETE SET NULL`). |

## Publishing schedule (`/settings/publication-setup/publications/<id>/schedule`)

Each publication's publishing schedules are kept on its record: up to one per category (**Issue**, **Update**,
**Livestream**, each optional) in `calendar_publications.publishing_schedule` (JSON `{ issue, update, livestream }`,
shape `PublishingSchedules` in `modules/editorial/schedule.ts`; an older single schedule reads as the Issue one) and
`schedule_writer_id` (the usual writer, one per publication, one of the brand's editors, `ON DELETE SET NULL`). The
record page shows them in a **Publishing schedule** card (the Issue schedule in full, one line each for Updates and
Livestreams). The Schedule page has three collapsible parts, Issue / Update / Livestream: Issue is open, the others
stay closed (one line, "Not scheduled" or the schedule) until opened, so a publication that only sends issues looks
as before. Each part has the editor (how often, which days, holiday rule, send time, plan-ahead weeks, start/end,
notes; the usual writer only in the Issue part) with a live preview of the next four, and its own Save, which changes
only that part. "Not scheduled" on an Update or Livestream removes it. Every schedule's slots go on the Calendar as planned items, and the Calendar's Editorial Calendar (the planner) shows
them per category (`modules/editorial/README.md` → Editorial Calendar).
The same editor and save (`savePublicationSchedule`) also run from Settings → Calendar → Publishing schedules, which
lists a brand's publications and their schedules for people with Calendar settings; it edits this same record.

- **Frequency follows the Issue schedule.** The free-text Frequency field is gone from the edit form (and from the console
  Publications profile). `calendar_publications.frequency` is now the Issue schedule's plain word (Weekdays, Weekly, Several
  times a week, Daily, Monthly, On set dates), rewritten on every schedule save, so websites, Brain notes and the
  conflict checker that read it follow the schedule. Before a schedule is saved it keeps the old text, shown as a note;
  saving "No schedule" keeps that old text too, unless the record had a schedule with issue days (then it is cleared).
- **Agents** read and set it with `get_publishing_schedule` and `set_publishing_schedule` (`docs/AI-AGENTS.md`), which
  save through the same code as the page.
- **Migration** (`20261206140000_editorial_planner`): old text that names the days was turned into a schedule
  ("Daily (M-F)", "Mon–Fri", "Weekdays", "every trading day" → weekdays, skipping holidays; named weekdays such as
  "Weekly on Tuesday" → weekly on those days, moved to the next business day). It is conservative: text that also
  names a weekend day, adds or removes something ("plus", "and", "except", "no", "not"), uses ordinals ("2nd
  Tuesday") or a range other than Mon–Fri ("Mon-Thu") stays text. Everything else ("Daily", "Weekly", "Monthly",
  "As needed") was left as text to be set by hand.
- **Migration** (`20261206160000_schedule_categories`): every existing schedule became the Issue schedule.
- Saving writes audit `pubsetup.publication.schedule_updated` (`calendar_publication`, metadata `category`, `kind`…)
  and re-teaches the Brain: the publication note has a "Publishing schedule:" line ("Issues: …; Updates: …") and the
  facts a `schedule` field.
- Spreadsheet import no longer reads a Frequency column.

## Shared with the Publications registry

A publication's **Name** and **Code** are shared with its record in Console → Publications (`ispy_publications`, linked
by `linked_calendar_publication_id`). Saving either side updates the other; a code already used elsewhere is left
unchanged with a warning, and a renamed registry publication keeps its old name as an alias. Publication Setup only
writes to a registry publication whose publisher is linked to this organization. If the update fails, the save says
"Publications record not updated; it will be retried tonight" and the nightly job pushes it. The edit form says so
("Name, Code and Pub type: shared with Publications (console)…") when the record is linked. **Pub type** (where Tier
used to be) is the registry record's publication type: the Edit page shows it and saving writes it there (only for
this organization's own publisher; otherwise read-only). Publication Setup keeps no copy, and the old Tier is no
longer edited. Editors link automatically to the registry guru with their name on this organization's registry publications
or publishers, and the guru to the registry publications the editor
writes for; the editor page shows "Registry guru: <name>". The other way round, every registry guru that is an
editor of this organization's publisher (never a contributor-only or ignored guru) appears here as an editor: in the
brand of the publication it edits and linked to it (lead when it is the only editor, else co-editor), or, when none of
its publications is here yet, without a publication in its publication's brand, the brand named like the publisher or
the first brand. An existing editor with the same name is reused, not duplicated; nothing staff removed, unlinked or
archived comes back. This runs on Link to publisher, when a record is made from the registry, when console staff make
a guru an editor, and nightly (`features/ispy/setup-editors.ts`). The wiki does not show editors that are
contributor-only gurus. Those automatic guru links follow the editor: unlinking it
from a publication removes the guru's link there, changing lead / co-editor to another role makes it a contributor
(and back), archiving the editor removes or steps down its links and restoring brings them back. A link is kept as a
contributor when the guru's mail is on that publication's lists, and staff links set in the console are never touched.
When the guru is renamed in Console → Publications, its editors here take the new name; when the guru is removed,
its editors are unlinked (the removal's Undo links them again). Restoring an archived publication takes the
registry's current name and code. The nightly job `ispy.sync-publication-setup` fills what is
missing and lists name differences (never overwrites names).

It works the other way too: a publication staff add (or save) in Console → Publications under the publisher linked to
this organization, with a pub code and no Publication Setup record, gets one here straight away (name and code; its
type stays the registry's; in the registry brand's linked brand, the publisher's linked brand or the organization's only brand), so
it appears in the Wiki, VidRipper's Publication list and every app that reads Publication Setup. A record of the brand
with the same code or name is linked instead of adding a second one. The nightly job does the same for registry
publications added in the last 14 days. Audited `pubsetup.publication.created` (metadata `via: publications_registry`).

A new or imported publication here is added to the Publications registry when the organization is linked to a
registry publisher (Console → Organizations → **Publisher**), whatever its brands' niche, as well as for finance and
health brands and organizations with the Intel app.

Full rules: `docs/DATA-MODEL.md` ("Publication Setup and
the registry"); code: `apps/web/src/features/ispy/setup-sync.ts`.

## Categories (replace "Type")

- Publication Setup → **Categories**: add, rename, reorder (↑/↓), delete. Deleting a category in use asks whether to move its publications to another category or leave them uncategorized. Names are unique per brand, any case. Audited `pubsetup.category.*`.
- Each publication picks one category in its form (the "Type" select is gone). `pub_type` is kept untouched (additive policy) and still feeds the internal funnel rule, but no screen shows it any more: lists, detail, wiki and Brain notes show the category name.
- Migration `20261122120000_websites_members_categories` seeded one category per distinct Type each brand used (same name, old Type order) and filed each publication under it. Idempotent (`-- seed:begin/end` block, tested in `packages/db/src/pubsetup.test.ts`; `planCategorySeed()` is the pure mirror).
- Websites list publications grouped and ordered by category: category order, then the publication's order, then name (`groupByCategory()` in `categories.ts`). Wiki and Publication Setup lists keep the internal funnel grouping.
- Import: `"category": "<name>"` (created when missing, fill-only like every field; add `"category"` to `replace` to move publications). Legacy `"pubType"` is still read: stored in `pub_type`, and used as the category name when `category` is absent.
- "Questions and answers" (`faq`, pairs) shows as the FAQ on the website's publication page.

Why the calendar table: issues, send stats, Mini-Blog and the CUB/What's Working code all key on `calendar_publications` (by `brand_id` + `code`). Keeping the table, model name and every column means none of them change and no data moves; Publication Setup adds nullable or defaulted columns only. `slug` was backfilled from `code` (unique per brand, `-2` on a clash), `status` from `active`.

Rules:

- `active` stays the calendar's "show in pickers" flag: it is `false` for `status = retired` and for archived rows.
- Archive = `deleted_at` (soft delete). Archived publications drop out of pickers but old issues and stats keep them; restore puts them back and takes the registry publication's current name and code (`pushRegistryToSetup`; its warnings show in the notice). Nothing is hard-deleted.
- Changing a code moves everything that holds it, in the same transaction as the save: `calendar_issues.publication_code`,
  `calendar_list_mappings.pub_code` (Calendar settings' list → publication mappings) and `calendar_promos.product`
  (the calendar's promo pipeline), all within the brand (`repointPubCode` in `features/ispy/setup-sync.ts`). The audit
  entry `pubsetup.publication.updated` records `from`, `to` and how many rows of each moved. A code change made in the
  console's Publications (the registry sync) moves the same rows.
- Images (logos, cover, editor photo, brand logos) are `Bytes` columns. `/settings/publication-setup/image/<kind>/<id>` serves them to admins; other apps call `getImage()` and serve from their own route. Org image routes (this one, the Wiki's and the sidebar's `/brand-logo/<brandId>`) serve an image of **any brand the person may see** (`imageBrandId()` + `visibleBrandIds()` in `features/pubsetup/read.ts`), not only the brand picked in the switcher, so a second brand's logo shows on its own Brand defaults page.
- Platform staff can also set each brand's logos and main color from the console: Organizations → an organization → **Branding** (`saveOrgBrandBranding`, same `pub_brand_branding` row, audited to both logs).
- Email branding (email header image, default sender name/email, email footer) was removed from the app on 2026-11-17. Its columns stay (additive-only policy) but nothing reads or writes them. Nothing outside Publication Setup ever read them (funnels, Mini-Blog, forms and Calendar CUB emails have their own settings).

## Logos: two slots

Each publication and the brand defaults have two logo slots, named by the background they sit on:

| Slot | Columns | Image kind | Use |
| --- | --- | --- | --- |
| light | `logo_*` (the original columns) | `pub-logo` / `brand-logo` | white pages, light headers (dark artwork) |
| dark | `logo_on_dark_*` | `pub-logo-dark` / `brand-logo-dark` | dark headers (light artwork) |

- "Upload a logo" is sorted by its artwork (`features/pubsetup/logo-tone.ts` rasterizes with resvg and `logos.ts#toneFromPixels` measures the visible pixels; an opaque image is judged by its own border). WebP cannot be decoded, so it goes to the light slot with a note. Admins can replace, remove or swap either slot.
- Logos uploaded before the slots existed have `logo_sorted = false`. The read API checks each once and moves a light logo into the dark slot (no migration needed).
- **Render logos only through `logoFor(owner, background, brandFallback?)`** (`logos.ts`): the matching slot, then the other slot, then the brand's. It returns the image kind and the slot used, so a caller can put an other-slot logo on a contrasting tile. Pick the background the spot really has (a white card is `"light"`; a header on the primary color is `contrastText(primary) === "#ffffff" ? "dark" : "light"`).

## Pure code (this folder, tested in `pubsetup.test.ts`)

- `fields.ts`: **the field list** for publications, editors and branding (key, label, kind, group, limits, options). Forms, validation (`parseFields`), facts and Brain notes all read it. Add a field = one entry here + one column. It is a fixed schema, not a user field builder.
- `branding.ts`: `resolveBranding(publication, brandDefaults, brandName)`: own value → brand default → platform default, with the source of each value. Logos follow the same rule (see Logos).
- `logos.ts`: logo slots, `logoFor()`, artwork tone.
- `groups.ts`: funnel order for publication lists, `groupByFunnel()`: Free newsletters, Text letters & alerts (type "Text letter (SMS)" or "Alert service"), Front-end, Mid-tier, Back-end, High-ticket, Lifetime / bundles, Bonus / complimentary, Other. The registry type (Pub type) decides first: Free is free, Front-end / Back-end go to those sections; only a publication with no registry type falls back to the old Type "Free newsletter" or the old Tier (no longer edited or imported). Within a group: sortOrder, then name. Used by the wiki list and home and the Publication Setup list. With the site-wide publication types (Console → Admin Settings → Publication types, `publication_types`), each publication's type is read from its Publications registry record (`withPublicationTypes` in `features/publication-types/store.ts`): a type other than Front-end and Back-end (Pro…) gets its own section, placed right after the Front-end or Back-end type before it in the types list (Pro comes right after Back-end), and Front-end / Back-end / Free come from the type before any old Tier. The Front-end and Back-end sections use the types' names.
- **Pub type** (registry, `features/publication-types/setup-type.ts`): the Edit page's picker (in Tier's old place) reads and writes the registry publication's type; a new publication's type is set once its registry record is made. Read-only when the registry publication belongs to another organization's publisher; "Not in Publications yet" when there is none. It decides the wiki section, websites' free / paid, and how the Promo Model grades its promos. `read.ts` returns it as `publicationType` (key) and `typeLabel`. The old `tier` column is kept only as a fallback for publications with no registry type: it fills an empty registry type once (nightly job) and is then cleared, as it is when a type is chosen here.
- `brain.ts`: facts, Brain notes, `publicationPromptContext()` for AI prompts, `matchPublication()` (promo product → publication by code, slug or name).

## Brain

Every save (publication, branding, editor, editor link, archive/restore, brand defaults) runs after the response and:

1. stores a **facts** JSON on the row (`calendar_publications.facts`, `pubsetup_editors.facts`);
2. calls `teachBrain()` for the brand's mini-brain: one note per publication (`sourceRef` `pub:<id>`, folder `Publications`) and per editor (`editor:<id>`, folder `Editors`). Re-saving updates the same note.

### Facts shape (v1)

```json
{
  "version": 1,
  "kind": "publication",
  "ref": "pub:<uuid>",
  "brand": "Brand name",
  "updatedAt": "2026-11-17T12:00:00.000Z",
  "fields": {
    "name": "The Daily Edge",
    "code": "TDE",
    "status": "active",
    "launchDate": "2024-05-01",
    "deliverables": ["Daily issue", "Model portfolio"],
    "retailPrice": "$7,500/yr",
    "offers": ["Annual · $49 · per year"],
    "editors": ["Ada Lee (Lead editor)"],
    "archived": "yes"
  }
}
```

- `registry` (optional) holds the linked Publications registry id: `{ "publicationId": "<uuid>" }` for a publication,
  `{ "guruId": "<uuid>" }` for an editor. The note body carries the same as a line ("Publications registry:
  publication <id>"), so the Brain can join the note to the registry record. It is an id, never a copied name.
- `fields` keys are the `fields.ts` keys (`PUBLICATION_FIELDS` / `EDITOR_FIELDS`), plus `editors` (publication), `publications` (editor) and `archived`. (Facts before 2026-11-17 also carried `senderName`/`senderEmail`; they are no longer written.)
- Pricing (`retailPrice`, `lifetimePrice`, `otherRetailPrice`, `salePrice`, `pricingNotes`) is plain text exactly as typed, e.g. "$7,500/yr". Nothing computes or parses it.
- `orderFormUrl` is the retail order form; `priceStatus` (`draft` | `confirmed`) says whether the retail prices are confirmed; only actors with `support.publish` may confirm (`resolvePriceStatus`). Support Knowledge publishes the pricing record (retail prices, notes, offers, order form; never the sale price) only when confirmed, and re-syncs after every save. The wiki shows both, and the console's Publications page edits them.
- Values are a string or a list of strings. Only non-empty fields appear; layout-only fields (`sortOrder`) never do. An editor's `email` is never included.
- Pair fields are flattened: offers `"label · price · term"`, sample issues `"title url"`, social links `"label: url"`.
- A conflict checker compares `fields[key]` with what the Brain believes about `ref` and treats Publication Setup as the source of truth.

## Read API (`apps/web/src/features/pubsetup/read.ts`)

```ts
getPublications(orgId, brandId, { includeArchived?, activeOnly? }): Promise<Publication[]>
getPublication(orgId, brandId, idOrSlugOrCode): Promise<Publication | null>
getEditors(orgId, brandId, { includeArchived?, activeOnly? }): Promise<Editor[]>
getEditor(orgId, brandId, idOrSlug): Promise<Editor | null>
getBranding(orgId, publicationId): Promise<Branding | null>   // resolved, with sources
getBrandBranding(orgId, brandId): Promise<Branding>
getImage(orgId, kind, id, brandId?): Promise<{ data, mime, filename } | null>
findPublicationForProduct(orgId, brandId, product): Promise<Publication | null>
publicationPromptBlock(orgId, brandId, product): Promise<string>   // "" when none
getPickerOptions(orgId, brandId): Promise<{ publications: { code, name }[]; editors: string[] }>
```

Used today by Promo Analyzer (publisher/product/guru pickers) and Packager (publication block in prompts). `Editor.email` is internal: never show it on public or wiki pages.

## Integrations (`/settings/publication-setup/integrations`)

Each publication connects its own accounts here; nothing is shared across publications or the platform. The tab lists
every publication with its SMS signup status (Connected; Incomplete = something entered or switched on but not ready; Not set up = nothing entered) and how many funnel SMS forms use
it. **Set up** opens `/settings/publication-setup/integrations/<id>`: switch SMS signup on, the API address and system (blank
until entered: there are no platform defaults), default list code(s), source code and
campaign name, and the consent defaults. It cannot be switched on while incomplete. Saving is audited
(`pubsetup.publication.sms_integration_saved`, no secrets or contact details). The publication's page has an
**Integrations** button too. Action: `apps/web/src/features/pubsetup/integration-actions.ts`.
The Oxford Group's publications were given the account PLF used (Oxford Group SMS signup API, `iterablev2`, texts from
The Oxford Club, MTA privacy and SMS terms links) by migration `20261202170100_oxford_group_sms_account`; their list
codes are left for staff to enter, so they show Incomplete until then.

## Import (`/settings/publication-setup/import`)

Admins can bring publications, editors and images in from a JSON file. The rules live
in `import.ts` (pure, tested in `import.test.ts`):

```json
{
  "format": "pubcommand.publication-setup/v1",
  "brand": { "logo": "data:image/png;base64,…", "logoDark": "data:image/svg+xml;base64,…" },
  "publications": [
    { "code": "WAR", "name": "…", "slug": "…", "tagline": "…", "deliverables": ["…"],
      "retailPrice": "$7,500/yr", "lifetimePrice": "…", "salePrice": "…", "pricingNotes": "…",
      "offers": [{ "label": "…", "price": "…", "term": "…" }], "logo": "data:image/png;base64,…",
      "logoLight": "data:image/png;base64,…", "logoDark": "data:image/png;base64,…",
      "editors": [{ "editor": "Editor Name", "role": "lead" }] }
  ],
  "editors": [{ "name": "…", "title": "…", "shortBio": "…", "longBio": "…", "specialties": ["…"], "photo": "data:image/jpeg;base64,…" }]
}
```

- Field keys are the ones in `fields.ts`, and each record is validated exactly like the form.
  Bad records are skipped with a warning; the rest still import.
- Publications match on code, editors on URL name or name. A match only gets the fields it
  has left blank (and a logo/photo if it has none). Nothing typed in the app is overwritten,
  so re-running a file is a no-op.
- `logoLight` (for light backgrounds) and `logoDark` (for dark backgrounds) go straight to that slot; `logo` is sorted by its artwork into a slot the record did not name (`placeLogos`). Only empty slots are filled.
- The dry run changes nothing. Each saved publication and editor teaches the Brain, as a form save does.
- A file may list `"replace": ["offers", …]` (publication fields only, never name/code/status/color/slug).
  Those fields take the file's value on existing publications, including being cleared, and the dry run
  says "replaces …". Use it to correct something an earlier import got wrong.
