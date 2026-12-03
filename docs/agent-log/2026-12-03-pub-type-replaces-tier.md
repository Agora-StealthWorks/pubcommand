# 2026-12-03: Three Founders cleanup, and Pub type replaces Tier

**Asked:** status of the Three Founders → Paradigm Press merge; "I don't want it to exist at all"; Reporting should show
Paradigm Press; "Tier should be replaced with the Pub Type field".

**Done on production data (pubcommand-admin MCP):**
- Moved Three Founders Pub's last 3 Brain notes (ALN, James Altucher, ALN track record) to Paradigm Press.
- Checked: Three Founders Pub has no publications, promos, forms, sites, charts, roles or members left; ALN's registry
  record and its sales rows are Paradigm Press; no sales row names Three Founders.

**Shipped:** #154 Pub type replaces Tier (Publication Setup's type is the Publications record's `funnel`; Setup keeps
no copy; old `tier` used once to fill an empty type, then cleared).

**Open:**
- Stephen still has to click **Fold into another brand** on Three Founders Pub (console → Publications). The agent
  tools can't fold: `delete_brand` removes only the organization brand and leaves the registry brand unlinked, which
  breaks "one brand record". Fix `delete_brand` and add a fold tool.
- James Altucher's Setup editor is still filed under Three Founders Pub; the fold moves it.
- Proposed, not started: "one guru record" (Setup editors share the registry guru's id and read its name).

**Lessons:**
- `delete_brand` (platform-org-tools) predates one-brand-record: any admin tool that deletes one side of a linked pair
  must go through the same path as the console.
- Next's `after()` callbacks run concurrently, not in order: a step that depends on another (provision → set type) must
  be chained inside one callback.
- A "fill once" from a legacy column must clear that column, or it silently undoes a later clear.
- A branch whose PR was squash-merged: merge main into it and push normally (force-push is blocked in auto mode).
