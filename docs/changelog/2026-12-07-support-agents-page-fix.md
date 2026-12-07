---
title: Support Knowledge's Agents page opens again
date: 2026-12-07
summary: The Agents page in Support Knowledge showed "Something went wrong". It opens again and shows each agent's last 30 days of lookups, answers and gaps. Publication Setup's Integrations page had the same problem and is fixed too.
apps: [support, pubsetup]
---

Both pages count rows per agent or publication with Prisma `groupBy` on the tenant client (`tenantDb`), which only
allowed find, count, create, updateMany and deleteMany and threw `TenantIsolationError: Unsupported tenant operation
SupportApiCall.groupBy`. The tenant client now allows `groupBy` and `aggregate` with the same organization filter
added to their `where` (`packages/db/src/tenant.ts`). `module-isolation.test.ts` checks a grouped count and an aggregate
see only the organization's own rows, even when the `where` names another organization.
