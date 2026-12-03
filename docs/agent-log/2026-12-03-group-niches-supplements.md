# 2026-12-03: groups with several niches, supplements as products

**Shipped:** publishing groups can have several niches (`ispy_publishers.feeds`, groups only; `feed` = first
niche). Agora is set to FinPub + Health; MAHA / NewMarket publishers with no group go under Agora (migration
`20261203180000_group_niches_supplements`). New **Supplement** publication type (graded as its own group).
Reporting's market: a mixed group passes nothing down; members count by their own feed.

**Open:**
- The migration only moves MAHA / NewMarket if they exist as publishers with no group yet. If either is a brand of
  another publisher, or already in a different group, move it by hand in Publications → Manage.
- Production data could not be checked from this session (read-only prod query was refused by the auto-mode
  classifier).

**Lesson:** pnpm is not on this Mac's PATH. `npx -y pnpm@10.33.4` works, and tests that shell out to `pnpm` (Prisma
migrate in `beforeAll`) need a `pnpm` shim on PATH. `duplicate-check.test.ts` needs `DATABASE_URL` set locally (fails
the same way on main).
