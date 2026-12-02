# How PubCommand is built (the coding-agent team)

PubCommand is built and maintained by AI coding agents (Claude Code and others) working with
Stephen. Their rules live in `AGENTS.md` at the root of the repository; `CLAUDE.md` imports it.

## The team

- **Master Agent.** The main session. It talks to Stephen, plans the work, does small jobs itself
  and hands specialist work to the agents below. It coordinates them all, since they cannot start
  each other.
- **GitHub agent.** Ships finished work: merges the latest `main`, runs the quick checks, commits,
  opens the pull request and merges it when CI is green. Its steps are the `/ship` skill
  (`.claude/skills/ship/SKILL.md`).
- **Railway agent.** Hosting and domains: watches every deploy after a merge, reads logs, manages
  variables, services, custom domains and DNS records, and confirms Postgres backups. It never
  deletes services, volumes or domains.
- **QA agent.** Checks each change against the rules (docs updated, actions audited, migrations
  present, tenant isolation, no secrets, one record per real thing: no copied names or codes, see
  `docs/DATA-MODEL.md`), reviews code quality and runs the tests. It reports and
  does not fix.
- **Database agent.** Reviews every schema change and migration for data loss, tenant isolation
  and changes that would break the running app or lock large tables. It is read-only on production.
- **Brain agent.** Keeps the Master Brain healthy: learning jobs running, no duplicates, notes
  organized and findable, every app that produces knowledge feeding it, and the brain-learning
  goals met. It soft-deletes and moves notes only through the audited tools.
- **User Interface agent.** Keeps the interface simple as features are added: less on each screen,
  fewer steps, the same words and components everywhere, layouts that work on phones. It makes
  small fixes and proposes bigger ones to Stephen.

- **Support Docs agent.** Writes the plain-language side of every change: a changelog entry
  (`docs/changelog/`, a simple summary plus the technical "Read more") and the matching Support
  tutorial (`docs/tutorials/`), and checks that every app has a tutorial. Everyone who uses
  PubCommand reads these in the Support page and the support chat.

Agent definitions: `.claude/agents/<name>.md`.

## How a change ships

1. The Master Agent makes the change with its doc update and audit logging.
2. QA always reviews it; Database reviews schema changes; UI reviews page changes; Brain reviews
   Brain and learning changes; Support Docs writes the changelog entry and tutorial for any
   user-facing change.
3. The GitHub agent runs quick checks only for what changed, opens a pull request and merges it
   once CI (`.github/workflows/ci.yml`, on the PR: lint + typecheck, every test against Postgres, the build, as three parallel jobs)
   is green.
4. Merging to `main` deploys to Railway; migrations run on boot. The Railway agent checks the deploy.
5. The session ends with a note in `docs/agent-log/`: what shipped, what is open, and lessons, which
   the next session reads first.

## Every week

Besides reviewing each change as it is made, the whole team runs once a week (Monday early
morning, New York): a scheduled session where the Master Agent has every agent review the week's
merged changes and its own area. Brain does a full health check, UI a whole-app pass, Database a
security and performance review, QA a rules and test sweep of the week's merges, Railway a
hosting, domain and backup check, and GitHub a cleanup of stale branches and stuck pull requests.
Small, safe fixes ship as one pull request; bigger proposals and a scorecard go into that week's
note in `docs/agent-log/`.

The report is delivered to Stephen's admin agent **PC Principal** (a platform agent) as an
Operations Brain note titled **Agent team weekly review YYYY-MM-DD (for PC Principal)**, saved with
`save_operations_note`. PC Principal finds the latest with `search_operations_brain` for
"Agent team weekly review" and follows up with Stephen.

## Where agents run

Cloud sessions use the **PubCommand** environment. Its setup script installs the packages,
builds the Prisma client and prepares a local Postgres database, so every test can run in the
session. The platform MCP server (`.mcp.json`, `admin.pubcommand.com/api/mcp`) gives the Brain
agent live access to the Master Brain once a platform agent key is saved on that environment.
