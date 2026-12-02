# 2026-12-02: Per-publication SMS signup (Publication Setup → Integrations)

## Shipped

- Publication Setup has an **Integrations** tab. Each publication sets its own SMS signup account (Oxford Group SMS signup API → Iterable, `system: iterablev2`): API address, system, default list code(s), source code, campaign, consent defaults. Stored on `calendar_publications.sms_*`. Nothing org- or platform-wide.
- Funnel SMS forms pick a publication under **Send sign-ups to** and can override list code(s), source code and campaign. New sign-ups are posted server-side with the plugin/PLF contract; each opt-in records delivery status. Failed ones are counted on the SMS forms tab with **Retry failed sign-ups**; the CSV shows delivery.
- Migration `20261202170000_publication_sms_signup` (additive).
- Branch `feat/pub-sms-integrations` (committed locally; push and PR pending).

## Open

- Existing SMS forms pick no publication, so they keep sign-ups in PubCommand only until someone picks one.
- The Oxford Group's publications have the PLF account (API, `iterablev2`, The Oxford Club consent, MTA links) from migration `20261202170100_oxford_group_sms_account`, but no list codes (Stephen: "Don't set up any codes for lists"). Staff enter each list code (Matt McCall's in PLF was `FMSMS`) and switch it on. Other organizations show Not set up; there are no platform defaults.
- The plugin API has no key; if Oxford Group adds one per account, add an encrypted field (`packages/auth/src/secret-box.ts`).
- Database tests were not run locally (no Postgres); CI runs them.

## Lesson

- Before PubCommand, the SMS form's link to Iterable lived only in OxfordHub PLF (`~/github/plf/lib/sms-shared.ts`, `app/api/sms/route.ts`). The PubCommand rebuild captured sign-ups but dropped the delivery. Check the PLF source when porting a PLF feature.
- Another session was editing the main checkout at the same time; work in a separate worktree.
