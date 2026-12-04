# 2026-12-04: Copy tools app and draft promo guards (Calendar redo, step 2)

Plan: `docs/agent-log/2026-12-04-calendar-copy-tools-plan.md` (steps 3–9 still to come).

## Shipped

- **#168 Draft promo guards.** Every promo reader leaves out `lifecycle = 'draft'` (`NOT_DRAFT_PROMO` from
  `@pubcommand/db`, `lifecycle <> 'draft'` in raw SQL); `draft-filter.test.ts` scans every promo read, child-table
  `promo:` filter and raw `FROM`/`JOIN promos` and needs the filter or a `// draft-promos: <reason>` comment. Lookups
  that ask "does a promo already own this code" include drafts on purpose and skip instead of creating a duplicate.
  Dedupe never folds or moves a draft or a promo with a project (a live project promo may win). Registry merges,
  publication and guru removal (with Undo) and the brand fold keep Copy tools links whole. Drafts' visibility cannot
  be changed. `editorial.drafts.view_all` is never given to AI agents.
- **#169 Copy tools app** (`modules/copy-tools`): private Big Ideas, copy platforms (MTARIX form), Review and send (no
  approval step) creating the draft promo and its promo project in one transaction and emailing the "COPY PLATFORM"
  Word document through the organization's Resend set-up; per-brand email settings; Research Extractor under Copy
  tools (card field `under`); built-in **Copywriter** role; migration `20261205100000_copy_tools_app` gives Copy tools to
  everyone who had Research Extractor (grants, template grants, role overrides, groups, plans, default apps).

## Open

- Small, from review: `ispy/merge.ts` `mergePublications` and the publication-to-list path do not put the moved copy
  counts in their audit (only the merge popup does); the duplicate review does not pre-select a promo with a project as
  the one to keep (refusal shows a plain message); copy import counts a draft-held code as "code elsewhere".
- Draft copy must move into `promo_versions` only at Go Live (step 4): child-table readers are safe only because a
  draft has no copy, analyses or predictions.
- Settings → Brands → Remove still cascade-deletes a brand's big ideas, as it does all that brand's data.
- Copy tools UI proposals (ui agent): a "still needed" checklist beside the platform form; cards instead of the table on
  phones; recipients you can take off for one send; Email settings into Settings → Calendar per brand (step 3).
- Not built: outside copywriters (field kept, never read from forms), the console super-admin view of everyone's ideas.

## Lessons

- A migration that copies one app's role grants to a new app must also copy `platform_role_template_grants`,
  `role_app_overrides` and group app rows, or the boot role sync (`syncOrganizationRoleTemplates`) takes the grants away
  again on the next deploy. Now a rule in AGENTS.md "Checks and shipping".
- Database tests flake when two test runs (e.g. a subagent's worktree) share the local Postgres; rerun a lone failure
  alone before chasing it.
