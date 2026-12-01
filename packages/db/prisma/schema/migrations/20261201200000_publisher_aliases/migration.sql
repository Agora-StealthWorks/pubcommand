-- Publishers get aliases (other names they go by, e.g. how Reporting's sales data names them), like publications,
-- brands and gurus. Edited in Console -> Publications -> a publisher; matching uses them (docs/DATA-MODEL.md).
ALTER TABLE "ispy_publishers" ADD COLUMN "aliases" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
