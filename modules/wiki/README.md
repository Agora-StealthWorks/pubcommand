# Wiki (`wiki`)

The organization's read-only reference for every publication and editor of the brand: description, audience, offers,
branding, editors, promos, recent iSpy emails, track record and approved testimonials. Everyone with `wiki.read` can
use it (left menu → **Wiki**, `/wiki`). Nothing is edited here: Publication Setup is the source (admins get **Edit in
Publication Setup**), testimonials come from the Testimonials app's approved read API, and promos from the Promo
Analyzer by their registry link: every promo linked to the publication, whichever organization keeps it (a console
VidRipper capture included; never a "Platform admins only" one). The organization's own promos open their record;
one kept elsewhere opens read-only on `/promo-studio/shared/<id>`.

## Pages

- **Home** (`/wiki`): search, counts (publications, editors, approved testimonials), current publications grouped by
  section, editors, and the latest approved testimonials.
- **Publications** (`/wiki/publications`): Active / Retired / All, searchable, grouped by section.
- **Publication** (`/wiki/publications/<code or slug>`) and **Editor** (`/wiki/editors/<slug>`) pages.

## Sections: one per publication type

Publication lists are grouped with `modules/pubsetup/groups.ts#groupByFunnel` (the same rule as Publication Setup's
list): Free newsletters, Text letters & alerts, Front-end, Mid-tier, Back-end, High-ticket, Lifetime / bundles, Bonus /
complimentary, Other, from each record's Pub type (its Publications type), else its old Type and Tier.

Each publication's **publication type** (Front-end, Back-end, Pro…) is read at display time from its Publications
registry record (`ispy_publications.funnel` of the registry publication linked to the Publication Setup record;
`features/wiki/data.ts#wikiLists` via `withPublicationTypes`), with the site-wide list of types (Console → Admin
Settings → Publication types). Every type other than Front-end and Back-end gets **its own section** with the type's
name, in the list's order: Pro comes right after Back-end. The Front-end and Back-end sections take the types' names, and
the Free type goes to Free newsletters. Only a publication with no registry type is placed by its old Tier. Archived types keep their section
while publications still have them.

## Rules

- Archived publications and editors are not shown; retired ones only under Retired / All.
- The wiki lists editors, not contributors: an editor linked to a registry guru that is contributor-only (support staff
  seen in mail, `ispy_guru_publications` roles all `contributor`) is hidden from the editor lists, publication teams,
  search and editor pages (`features/wiki/data.ts#contributorEditorIds`). Editors brought in from the Publications
  registry (`features/ispy/setup-editors.ts`) show here right away, with or without a bio.
- Data comes only from the Publication Setup read API (`features/pubsetup/read.ts`) and the registry; the wiki stores
  nothing of its own, so it is never out of date.
