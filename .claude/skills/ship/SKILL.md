---
name: ship
description: Commit, push, open a PR, merge when CI is green and confirm the Railway deploy for PubCommand. Use whenever work is ready to commit or deploy.
---

# Ship a PubCommand change

Do these steps in order. Do not ask permission to commit, merge or deploy. Never overwrite
someone else's work.

1. **Up to date.** `git fetch origin main && git merge --no-edit origin/main`. If there are
   conflicts, keep both sides' intent, never drop the other side's work, and re-run step 3.
2. **Rules.** Each change that alters what the app does has its doc updated in the same commit,
   each new create/change/publish/delete calls `appendOrgAudit()` / `appendPlatformAudit()`, and each
   schema change has a migration. A user-facing change also has a `docs/changelog/` entry and its
   `docs/tutorials/` tutorial updated (the `support-docs` agent writes them). (The `qa` agent checks
   this. If it was not run, check the diff.)
3. **Quick checks, only for what changed.** Skip for changes to markdown and agent files only.
   ```bash
   pnpm install --frozen-lockfile   # only if node_modules is missing
   pnpm db:generate                 # only if node_modules was just installed or the schema changed
   pg_isready || service postgresql start   # cloud PubCommand environment: Postgres is installed and migrated
   pnpm lint
   pnpm turbo typecheck test --filter='...[origin/main]'
   ```
   If Postgres still is not running, database tests failing with a connection error is expected:
   note it in the PR. Any other failure: fix it before going on.
4. **Commit.** A short, plain title of what changed for people (e.g. `Funnels: price size on phones`),
   then a few lines on why. Push your own branch: `git push -u origin <branch>`.
   Retry network errors up to 4 times. If the push is rejected, merge the remote branch, never force-push.
5. **PR.** Open a PR from your branch to `main`, titled like the commit, with a short summary and
   a note on anything CI must cover (e.g. database tests).
6. **CI.** Wait for the `CI / verify` check. Green: merge (merge commit, keep the branch history).
   Red: read the failing job's log, fix, push, wait again. Never merge red and never skip or disable a test.
7. **Deploy.** The merge starts a Railway deploy of `pubcommand`. Check it once a few minutes later
   (the `railway` agent, or `https://pubcommand.com/api/health`). A deploy can sit at DEPLOYING
   with no logs for 15+ minutes and then finish: wait, do not cancel or redeploy. If it FAILED,
   read the build and deploy logs and fix forward with a new PR.
8. **Report and log.** Tell Stephen in one or two lines: what shipped, the PR link, deploy status.
   Write the session note in `docs/agent-log/` (see `AGENTS.md`).
