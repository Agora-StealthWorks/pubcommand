# 2026-11-29 — Railway builder check for `pubcommand`

## Finding
Reported: deploys of 9b9fd64 (#46) built with DOCKERFILE, but 38d83cd (#45) and ab3ea35 (#47) with RAILPACK.
Checked on Railway (read only): all three deployments (and the five before them) have
`meta.serviceManifest.build.builder = DOCKERFILE`, `dockerfilePath = /Dockerfile`, a
`propertyFileMapping` from `railway.json`, and build logs with `load build definition from Dockerfile`
and the Dockerfile's `[build 1/17]`…`[runner 6/6]` stages. No deploy used Railpack.

The RAILPACK reading comes from the **service's own settings** (`serviceInstance`: builder RAILPACK,
no `dockerfilePath`, no `railwayConfigFile`). Railway reads the root `railway.json` on every deploy and
overrides those settings, so the service settings never show what ran. Only one app service exists
(`pubcommand`, plus Postgres and Redis), one environment, and every deploy came from `main` on
`Agora-StealthWorks/pubcommand`, so nothing else overrides it.

Watching the next deploy (ed907c1, from #48) showed where the report came from: while it was
BUILDING its manifest said RAILPACK with no Dockerfile path, although its build log already ran the
Dockerfile stages; at DEPLOYING it switched to DOCKERFILE `/Dockerfile`, and it finished SUCCESS
(health 200). 38d83cd and ab3ea35 were most likely read while they were still building.

## Shipped
- `DEPLOY.md`: "How `pubcommand` is built" (where the builder is pinned, how to read it from a deployment, keep `railway.json` at the root).
- `.claude/agents/railway.md`: read the builder from the deployment, not the service settings.
- Follow-up PR: a deployment that is still BUILDING also shows RAILPACK; read the builder after the build.

## Open
- Optional for Stephen: set the service's builder to Dockerfile and config path to `/railway.json` in the dashboard so it matches. No change to how deploys build.
- The deployment manifests show `deploy.startCommand` and `deploy.healthcheckPath` as null although `railway.json` sets them, and the build logs have no healthcheck lines. The Dockerfile's `CMD` runs `scripts/start-web.sh` anyway. Worth confirming in the dashboard whether the `/api/health` healthcheck gates deploys.

## Lesson
- A deployment's `serviceManifest.build` says RAILPACK while BUILDING and only shows the config-as-code values from DEPLOYING on. Read the builder after the build, or from the build log.
- On Railway, `serviceInstance` fields are the stored defaults; config-as-code overrides them per deploy. Read a deploy's real build settings from `deployment.meta.serviceManifest` or its build logs.
