# 2026-12-10: Every launched promo visible to every organization

Stephen: "The only promos hidden from promo directory and analysis should be ones that are not launched yet."

**Shipped:** every launched promo is shown to every organization (directory, shared profile with copy and analysis,
wiki, brain map, agents, Reporting ◆). Drafts stay hidden; money still only for the owner and the console. Removed the
console Promo Model → Sharing page, the organization Settings → General → Promo sharing form and the per-promo
Visibility control. `OWNER_VISIBLE`, `MARKET_VISIBLE` and `ownerWhere` stay as the one place readers ask and hide
nothing. No migration: `promos.visibility`, `promo_default_visibility()` and the `org_settings` sharing columns are kept
but unused (a later cleanup migration could drop them).

**Note:** a registry publisher marked "hide from other organizations" no longer hides its promos (its name is still
not shown to other organizations). Stephen can ask to restore that filter if he wants it.

**Lesson:** some agents/*.test.ts files need `DATABASE_URL` set explicitly when run alone locally
(`DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/pubcommand`); without it they fail at load, not on the change.
