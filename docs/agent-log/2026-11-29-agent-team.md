# 2026-11-29 Agent team and ship protocol

## Shipped
- `AGENTS.md` is now the single source of agent rules; `CLAUDE.md` imports it.
- Subagents in `.claude/agents/`: github, railway, qa, database, brain, ui. The main session is the Master Agent.
- `/ship` skill (`.claude/skills/ship/SKILL.md`): quick checks for what changed; CI is the full gate.
- Session notes live here (`docs/agent-log/`).

## Open
- `DEPLOY.md` describes an `ispy` service and a `pubcommand-files` bucket; the Railway API
  (2026-11-29) shows only `pubcommand`, `Postgres` and `Redis` in project PubCommand.
- The Brain agent needs the platform MCP server (`admin.pubcommand.com/api/mcp`) connected to
  read live Brain content; without it it works from the code.
- No `.claude/settings.json` permission allowlist yet (Stephen to add; agents cannot grant themselves permissions).
- No cloud setup script yet: each cloud session installs packages from scratch and has no Postgres.

## Lesson
- Railway project ids and the deployments query are in `.claude/agents/railway.md`. The API token is
  workspace-scoped: `projects` at the top level returns nothing; go through `me { workspaces { projects } }`.
