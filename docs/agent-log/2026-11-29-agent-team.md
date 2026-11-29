# 2026-11-29 Agent team and ship protocol

## Shipped
- `AGENTS.md` is now the single source of agent rules; `CLAUDE.md` imports it.
- Subagents in `.claude/agents/`: github, railway, qa, database, brain, ui. The main session is the Master Agent.
- `/ship` skill (`.claude/skills/ship/SKILL.md`): quick checks for what changed; CI is the full gate.
- Session notes live here (`docs/agent-log/`).
- `.claude/settings.json` allowlist for git (not pushes to `main`) and pnpm build/test commands,
  approved by Stephen. Auto mode blocks agents from writing permission rules; Stephen switched
  out of auto mode to approve it.

- Cloud environment **PubCommand** (personal) with a setup script: pnpm install, Prisma client,
  local Postgres created and migrated (stopped at the end; start it with `service postgresql start`).
  Tested here: 12 s, then all 17 `packages/db` test files passed. The Railway token is saved on it.
- `.mcp.json` adds the platform MCP server (`admin.pubcommand.com/api/mcp`) as `pubcommand-admin`
  for the Brain agent.
- `DEPLOY.md`: there is no `ispy` service yet (the web service runs iSpy jobs); the files bucket exists.
- Weekly scheduled run of the agent team (see the scheduled task "PubCommand weekly agent review").

## Open
- The platform MCP server needs a platform agent key (`pca_`) saved on the PubCommand environment
  for `admin.pubcommand.com`; until then the Brain agent works from the code.
- The setup script is proven only when a fresh session starts on the PubCommand environment.

## Lesson
- Railway project ids and the deployments query are in `.claude/agents/railway.md`. The API token is
  workspace-scoped: `projects` at the top level returns nothing; go through `me { workspaces { projects } }`.
