/**
 * Reporting products, database side (reporting-products.ts is the pure part): Reporting's sales rows grouped in SQL.
 * sales_records is a platform table. The SQL is written inline with plain parameters (AGENTS.md: no Prisma.sql
 * fragments).
 */
import { platformTx } from "@pubcommand/db";
import { mainProductByCode, productsFromRows, type CodeProduct, type CodeSalesRow, type ProductGroupRow, type ReportingProduct } from "./reporting-products";

/** Every distinct (affiliate, item code, item name) in Reporting, with its sales-row counts by pub type. */
export async function loadReportingProducts(): Promise<ReportingProduct[]> {
  const rows = await platformTx((tx) =>
    tx.$queryRaw<ProductGroupRow[]>`
      SELECT affiliate, item_code AS "itemCode", item_name AS "itemName", pub_type AS "pubType", count(*)::int AS rows
      FROM sales_records
      WHERE affiliate <> '' OR item_code <> '' OR item_name <> ''
      GROUP BY affiliate, item_code, item_name, pub_type`,
  );
  return productsFromRows(rows);
}

/** Each creative code key's main product in Reporting (the most common affiliate and item code of its sales rows). */
export async function loadCodeProducts(codeKeys: readonly string[]): Promise<Map<string, CodeProduct>> {
  const keys = [...new Set(codeKeys.filter(Boolean))];
  if (!keys.length) return new Map();
  const rows = await platformTx((tx) =>
    tx.$queryRaw<CodeSalesRow[]>`
      SELECT code_key AS "codeKey", affiliate, item_code AS "itemCode", item_name AS "itemName", count(*)::int AS rows
      FROM (
        SELECT regexp_replace(upper(creative_code), '[^A-Z0-9]', '', 'g') AS code_key, affiliate, item_code, item_name
        FROM sales_records
        WHERE creative_code <> ''
      ) s
      WHERE code_key = ANY(${keys}::text[])
      GROUP BY code_key, affiliate, item_code, item_name`,
  );
  return mainProductByCode(rows);
}
