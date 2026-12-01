---
title: "Publications: one list of publishers, publications and gurus"
date: 2026-12-01
summary: "Publishers, publications and gurus now come from one list, Publications, in the console menu. Promos pick them from that list, so names and pub codes are the same everywhere, and a promo's front-end or back-end comes from its publication. You can also filter the Promo Directory by guru."
apps: [promo-studio, ispy, console]
---

- **Rule** (`AGENTS.md` "One record per real thing", `docs/DATA-MODEL.md`): every real thing has one canonical record and one edit place; apps link by id and never copy names or codes; free text resolves to the owner or goes to a review list.
- **Console menu → Publications** (`/publications`, `/publications/gurus`, `/publications/unlinked`), moved from iSpy (old `/ispy/publications` and `/ispy/gurus` links redirect). Permission `platform.ispy.manage`, as before.
- **Migration `20261201120000_publications_registry`**: `ispy_publications.code` (upper case, unique per publisher) and `funnel` (front_end | back_end), both backfilled (code from the linked Publication Setup record, else its lists' most common editorial code; funnel from the Publication Setup tier, else the majority Reporting pub type of sales with that code prefix); `promos.publisher_ref_id`, `publication_ref_id`, `registry_link_source`, `bucket_source`; new `promo_gurus` (tenant row-level security) and `registry_link_reviews` (platform only).
- **Job `promo-model.link-registry`** (nightly, after the Promo Model backfill, Run now): links promos from their legacy text (exact name, alias or pub code; ambiguous or unmatched → review list), idempotent, never overwrites a link or touches links a person set. Promos are also linked after their review.
- **Promo record**: registry publisher, publication (code) and gurus with cascading pickers (`promo.registry_linked`); legacy text greyed with "Link to Publications". Type shows its source: set by staff → from publication → from promo type → Jev guess.
- **Promo Directory**: Publisher, Publication and new Guru filters use registry ids and cascade; columns show registry names; Type uses the resolved value.
- **Agents**: `promo_get` returns registry names (`linked: true/false`) and `bucket_source`.
