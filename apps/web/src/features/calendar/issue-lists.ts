import type { Prisma } from "@pubcommand/db";

/**
 * A Calendar issue's list (calendar_issues.list_id) is a live list of the issue's registry publication: the
 * publication linked to the issue's Publication Setup record (docs/DATA-MODEL.md "Calendar events and issues"). When a
 * list moves to another publication, is retired, or a record's registry link changes, the issues that named one of
 * these lists and no longer fit lose it (they get "No list"; nothing else changes). Runs in an iSpy/platform
 * transaction (row-level security bypassed). Returns how many issues lost their list.
 */
export async function clearIssueListsNotOfTheirPublication(tx: Prisma.TransactionClient, listIds: readonly string[]): Promise<number> {
  const ids = [...new Set(listIds)];
  if (!ids.length) return 0;
  return tx.$executeRaw`
    UPDATE calendar_issues ci SET list_id = NULL
    WHERE ci.list_id = ANY(${ids}::uuid[])
      AND NOT EXISTS (
        SELECT 1
        FROM ispy_lists l
        JOIN ispy_publications p ON p.id = l.publication_id AND p.deleted_at IS NULL
        JOIN calendar_publications cp ON cp.id = p.linked_calendar_publication_id
        WHERE l.id = ci.list_id
          AND l.deleted_at IS NULL
          AND cp.organization_id = ci.organization_id
          AND cp.brand_id = ci.brand_id
          AND cp.code = ci.publication_code
      )`;
}
