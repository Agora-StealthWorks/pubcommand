# Data model: one record per real thing

PubCommand keeps **one canonical record for every real-world thing** (a publisher, a publication, a guru, a promo, a
sale…) and **one place where admins edit it**. Every app links to that record by its id and reads the name, code and
other identity fields from it when it shows them. Nothing keeps its own copy. This keeps the data consistent: an admin
renames a publication or fixes a pub code once, and every app, the Brain and the AI agents see the change.

The rule for coding agents is in `AGENTS.md` ("One record per real thing").

## Who owns what

| Real thing | Owner (the one record) | Where admins edit it |
| --- | --- | --- |
| Publishing group, publisher, brand / franchise, publication (pub code, front-end or back-end), list, guru | The **Publications registry**: `ispy_publishers` (groups are publishers of type GROUP), `ispy_brands`, `ispy_publications`, `ispy_lists`, `ispy_gurus`, `ispy_guru_publications` | Console → **Publications**: each record's profile (Publishers, Brands, Publications, Gurus) and **Manage** (the full editor) |
| Promo | The universal promo record: `promos` (with `promo_codes`, `promo_versions`) | The promo record page (console and organization sites, under Promos) |
| Organization and brand (who uses PubCommand, tenancy) | `organizations`, `brands`. Registry publishers and brands point at them (`linked_organization_id`, `linked_brand_id`) | Console → Organizations (with **Link to publisher**); organization Settings |
| Publication Setup details (description, offers, logo, tier) | `calendar_publications`. A registry publication points at its record (`linked_calendar_publication_id`); the record's name and code are a cache of the registry's, kept in sync both ways (below) | Publication Setup (name and code: either place) |
| Sales | Reporting's `sales_records` | Console → Reporting |
| Promo results | `promo_pulls` (computed from sales) | Computed by the Promo Model |
| Staff and users | `users` (with `platform_staff` and organization memberships) | Console → Users; organization Settings |

## The rules

1. **Link by id.** A table that needs a publisher, publication or guru stores its id (a foreign key), never its name.
   Promos store `publisher_ref_id`, `publication_ref_id` and `promo_gurus` rows.
2. **Read the name from the owner.** Pages, exports, Brain notes and agent answers look the name, pub code and
   front-end/back-end up from the owner when they show it.
3. **No copied identity fields.** No second copy of a name, code or alias anywhere else, including Brain notes. A
   stored, resolved value is allowed only with the owner's id beside it and recomputed when the owner changes. Example:
   `promos.bucket` (front-end / back-end) is recomputed from the linked publication's funnel, and `promos.bucket_source`
   says who decided it.
4. **Free text is input only.** Text a person types or the AI extracts (the promo's old Publisher, Product and Guru
   fields, a review's OFFER and INTEL sections) is resolved to the owner: exact name, alias or code, ignoring case, a
   leading "the", punctuation and "&" vs "and". When it matches no record, or more than one, it goes to a review list
   (Console → Publications → **Unlinked promo fields**). It never creates a new record by itself; only a person does
   that, from the review list or the Publications page.
5. **Missing field? Add it to the owner.** When a feature needs something about a publication (a pub code, its funnel
   position), the field goes on the publication, and the feature reads it from there.
6. **One edit place.** Each owner has one page where admins edit it, and every change there is audited.

## Promos and the Publications registry

- A promo's **publisher**, **publication** and **gurus** come from the registry. The promo's old text columns
  (`publisher`, `product`, `gurus`) stay only as legacy input: they are shown greyed with "Link to Publications"
  until linked.
- Linking a promo to a publication links its publisher too (a publication has one publisher), and its guru when the
  publication has exactly one guru; with several, the picker suggests them.
- Pickers and filters cascade from the registry relations: a publisher limits publications and gurus to its own; a
  publication sets its publisher and limits gurus to those linked to it; a guru limits publications to its own.
- A promo's **front-end / back-end** is resolved in this order: a person's override on the promo → its publication's
  funnel → the Analyzer promo type → Jev's guess (last resort) → unknown.
- The job `promo-model.link-registry` (nightly, after each Promo Model backfill, and from Usage → Jobs) fills empty
  links on every promo, never overwrites a link and never touches links a person set; a promo is also linked right
  after its review finishes.
- A creative code links its publication only through the **longest** pub code it starts with ("AWN1…" is AWN1, not
  AWN), and only among the promo's known publisher or, when none is known, its organization's own publishers.
- An organization only sees and links registry records it may see: a publisher marked "hide from other
  organizations" in iSpy (and its publications and only-there gurus) is left out of that organization's pickers,
  filters and automatic linking, unless the publisher is linked to that organization. The console sees everything.
- When a publication moves to another publisher, its promos' publisher moves with it, audited on each promo's
  organization.
- A creative code with Reporting results (`promo_pulls`) and no promo gets exactly one promo record (job
  `promo-model.results-records`), placed by its publication's organization and brand and linked to the registry by id;
  a code already on a promo (creative, alias, merged or in `promos.promo_code`) never gets a second one.
- Another organization's promo is never copied to show it: "Sent by other organizations" and the console's complete
  Promo Directory read the owner's one record (`docs/PROMO-MODEL.md`).

Code: `apps/web/src/features/promo-model/registry-core.ts` (matching, cascading options, type order) and
`registry-links.ts` (database side, the job). Tables: `promo_gurus` (organization table, tenant row-level security) and
`registry_link_reviews` (platform table).

## Publication Setup and the registry

A brand's own publications exist twice on purpose, as one record and its cache: the registry publication
(`ispy_publications`) owns the **name**, **pub code** and **funnel**; the Publication Setup record it links to
(`ispy_publications.linked_calendar_publication_id` → `calendar_publications`) keeps `name` and `code` as columns
because the Editorial calendar, send stats and many readers join on `calendar_publications.code`. They are kept
identical both ways:

- **Console → Publications saves a publication** (or a merge moves the link): its record takes the name and code. When
  the code changes, the record's calendar issues are re-pointed to the new code (as a Publication Setup save does). A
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
- **Names**: the registry allows 200 characters, Publication Setup 120. They are compared on the first 120 characters;
  a longer registry name is written to Publication Setup cut, and the cut name is never pushed back.
- **A registry publication that is renamed keeps its old name as an alias**, so promo text naming it still matches.
- **Funnel**: the registry's front-end / back-end fills the record's **Tier** ("Front-end" / "Back-end") only when the
  tier is empty. The tier (Free, Mid-tier, High-ticket…) and `pub_type` (Free newsletter, Alert service…) say more
  than the funnel, so they are never overwritten.
- **The job `ispy.sync-publication-setup`** (nightly, and from Usage → Jobs) fills what is missing on every linked
  pair (a registry publication with no code takes the record's; an empty tier takes the funnel). A record whose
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

The Brain notes Publication Setup writes for publications and editors carry the registry id they are linked to
(`Publications registry: publication <id>` / `guru <id>`, and `registry` in the facts JSON), so the Brain can join them.

Code: `apps/web/src/features/ispy/setup-sync.ts`.

## Record profiles, Link to publisher and Brain notes

**Profiles.** Console → Publications has a directory and a profile page for each kind of record: Publishers
(`/publications`, `/publications/publishers/<id>`), Brands (`/publications/brands/<id>`), Publications
(`/publications/publications/<id>`) and Gurus (`/publications/gurus/<id>`). Directories show every feed by default and
filter by search (name, alias, code), feed, publisher, type and "linked to an organization". A profile shows the
record, its relations (publisher → brands → publications → lists; gurus), the linked organization, the Publication
Setup (wiki) details, the newest 20 emails iSpy captured and the newest 20 promos (with the Promo Model's results tier
and prediction band, never money), with counts. The directories' counts are cached for five minutes and dropped on
every registry write. A guru's emails are the mail on its lists (`ispy_guru_lists`) plus mail
of the last 90 days whose `ispy_emails.gurus` names it (name or alias), counted up to 10,000.

**Edits on a profile write to the owner.** Identity (name, aliases, pub code, funnel, publisher type, sending
domains, the linked PubCommand brand) is saved on the registry row. A publication's Publication Setup details
(tagline, descriptions, frequency, status, positioning, audience, website and sign-up links, offers) and a guru's
editor bio (title, bios, specialties) are saved through Publication Setup's own save (`features/pubsetup/records.ts`),
so the organization's wiki changes with them and the registry ↔ Setup sync runs; the page says "Edited here updates
<organization>'s wiki too". Every edit is audited on the platform and on the record's organization. Moving a
publication to another publisher, merging and lists stay on **Manage**. Code: `apps/web/src/features/publications/`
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
next). Audited as `organization.publisher_linked` / `organization.publisher_unlinked` (`organization`) on the platform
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

