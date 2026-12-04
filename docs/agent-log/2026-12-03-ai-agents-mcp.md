# 2026-12-03: AI Agents MCP (levels, requests, branded connectors, MCP Advisor) and platform registry tools

## What shipped (branch `claude/beautiful-ride-uujnd0`)
- Platform registry tools: platform admin agents create, edit, move and retire registry publications, brands, gurus and lists, link brands, and manage publication types (`features/agents/platform-registry-tools.ts`). Brand and guru saves are shared with the console (`features/ispy/registry-records.ts`).
- Agent levels (`packages/core/src/agent-levels.ts`):
  - Org Viewer, Org Editor, Org Admin; Platform Viewer, Platform Editor, Platform Admin; Custom.
  - One access choke point, `loadAgentSubject` (`packages/db/src/access.ts`).
  - Every tool declares an effect (read, write, delete, admin), with a central gate (`toolOffered`, `withReasonRule`) and MCP annotations.
  - The page bridge refuses destructive buttons below Admin.
  - Server actions that delete, discard, remove, merge, unlink, revoke or archive call `assertAgentMay("delete", app)`.
  - Migration `agent_levels` (plus `agent_level_request_one_pending`). Existing org agents keep their role (`access_from_role`); platform agents map to Platform Admin or Platform Viewer.
- Requests: new agents start as Org Viewer, owners request the next level, and org admins approve, deny or set the level. The console decides any request. Platform agents show as "PubCommand team" in org screens.
- Branded "PubCommand MCP" by Agora StealthWorks:
  - Server icons, OAuth metadata and the connecting app's logo on sign-in.
  - The Connect page with Claude, ChatGPT and GrokBot cards (one-click plus the custom connector).
  - `/mcp` and `/privacy` pages.
  - The `mcp_listings` setting.
  - The listing kit, `docs/MCP-CONNECTOR-LISTING.md`.
- MCP Advisor (console → AI Models → MCP Advisor): findings, "Ask the advisor" (`agents.mcp-advisor`), a nightly report, and a 180-day call-log retention job.
- "AI Agents" is renamed to "AI Agents MCP" in navigation, headings and messages. Docs, changelog and tutorials are updated.

## Open
- **Not on `main` yet.** Pushing to `main` is refused by this session's permission check; Stephen merges, or allows the push.
- Stephen's to-dos before the directory listings:
  - Review the `/privacy` text.
  - Pick a public support email.
  - Decide whether a terms page is needed.
  - Set up a reviewer test org and account.
  - Confirm the spelling "Agora StealthWorks".
  - Submit to Claude's portal and OpenAI's, then paste the listing links in console → AI Agents MCP → Connectors.
- UI proposals awaiting Stephen:
  - A shorter console Agents page (move connect cards and the key form to a tab).
  - "Requests" → "Level requests".
  - Hide the Connect card once agents exist.
  - Don't repeat Advisor findings in the fallback advice.
  - Group "kept from role" badges.
- Bug left as is: after a member makes an agent with a key, their list shows it only after a reload.
- Not rendered: the OAuth consent pages (they need a real OAuth request).
- `promo_dedupe` and `registry_merge_publishers` have no undo tool (soft delete only).

## Lessons
- **Merging builder branches.** Builders in parallel worktrees all append to `allTools()` and `docs/AI-AGENTS.md`, and three of them created migrations with the same timestamp. Prisma orders migrations by folder name, so that is safe while they touch different tables, but give each builder its own timestamp.
- **Reviews matter.** A review after the merge caught what each builder's own tests missed:
  - role-kept agents could still reach Settings → Users through the page bridge;
  - about 30 delete actions were unguarded;
  - Custom effects were org-wide instead of per app.
  
  Always run `qa` on the merged branch, not only per builder.
- **Changelog visibility.** Changelog bodies are shown to every user (What's new), so never describe console-only features (platform agents and levels) there.
- **Pushing to `main`.** This session's auto mode refuses `git push origin HEAD:main` even when the project rules say to deploy. Ask Stephen to merge, or to allow it.

## Follow-ups shipped 2026-12-03/04
- Super admins connect platform agents through the shared address (`app.<root>/api/mcp`): the sign-in screen offers
  "Connect as a platform agent", and the console consent answers with the app host's issuer (RFC 9207 `iss`;
  Claude refused the mismatch).
- Add to GrokBot opens Cursor's web install page (the `cursor://` deeplink stays as a fallback), with manual steps.
  Everything people see says GrokBot. Stephen's computer did not open `cursor://` links at all; he was given the manual
  custom-connector steps (result not yet confirmed).
- Emergency off switch: platform-wide (super admins) and per organization (`agents.manage`).
  - It is checked on every MCP request and before every tool call in a batch, and on agent passes, OAuth grants
    (503 `temporarily_unavailable` + `Retry-After`, so connectors keep their tokens), consent pages and key creation.
  - Migration `20261204120000_agents_emergency_off` (with an FK ON DELETE SET NULL).

## Lessons (follow-ups)
- OAuth: answering a temporary refusal with `invalid_grant` makes clients throw away their tokens; use
  `temporarily_unavailable`. And `iss` must equal the issuer of the metadata the client read, even when another host
  approves.
- `cursor.com` and `help.openai.com` are not reachable from cloud sessions here: verify link formats with Stephen.
