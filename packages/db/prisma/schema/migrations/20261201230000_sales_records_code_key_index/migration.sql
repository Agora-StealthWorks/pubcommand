-- The Promo Analyzer reads a promo's Reporting results and mail dates by creative code key (docs/REPORTING.md
-- "Promo results from Reporting"): upper case, letters and digits only, the same normalizer as normalizeCode
-- (modules/promo-studio/performance.ts) and the pull job. Every such read filters on exactly this expression
-- (`regexp_replace(upper(creative_code), '[^A-Z0-9]', '', 'g') = ANY($1)`), so it is indexed; sale_date and
-- mail_date are included so a code's first and last sale and its mail dates come from the index.
-- Not in schema.prisma (Prisma cannot describe an expression index). Additive and idempotent.
CREATE INDEX IF NOT EXISTS "sales_records_code_key_idx"
  ON "sales_records" ((regexp_replace(upper("creative_code"), '[^A-Z0-9]', '', 'g')), "sale_date", "mail_date");
