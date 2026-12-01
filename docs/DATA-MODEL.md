# Data model: one record per real thing

PubCommand keeps **one canonical record for every real-world thing** (a publisher, a publication, a guru, a promo, a
sale…) and **one place where admins edit it**. Every app links to that record by its id and reads the name, code and
other identity fields from it when it shows them. Nothing keeps its own copy. This keeps the data consistent: an admin
renames a publication or fixes a pub code once, and every app, the Brain and the AI agents see the change.

The rule for coding agents is in `AGENTS.md` ("One record per real thing").

## Who owns what

| Real thing | Owner (the one record) | Where admins edit it |
| --- | --- | --- |
| Publishing group, publisher, brand / franchise, publication (pub code, front-end or back-end), list, guru | The **Publications registry**: `ispy_publishers` (groups are publishers of type GROUP), `ispy_brands`, `ispy_publications`, `ispy_lists`, `ispy_gurus`, `ispy_guru_publications` | Console → **Publications** (Publishers & publications, Gurus) |
| Promo | The universal promo record: `promos` (with `promo_codes`, `promo_versions`) | The promo record page (console and organization sites, under Promos) |
| Organization and brand (who uses PubCommand, tenancy) | `organizations`, `brands`. Registry publishers and brands point at them (`linked_organization_id`, `linked_brand_id`) | Console → Organizations; organization Settings |
| Publication Setup details (description, offers, logo, tier) | `calendar_publications`. A registry publication points at its record (`linked_calendar_publication_id`) | Publication Setup |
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

Code: `apps/web/src/features/promo-model/registry-core.ts` (matching, cascading options, type order) and
`registry-links.ts` (database side, the job). Tables: `promo_gurus` (organization table, tenant row-level security) and
`registry_link_reviews` (platform table).
