-- Track Record: remember the tabs found on a publication's last Google Sheet sync. Additive, nullable.
ALTER TABLE "track_record_services" ADD COLUMN "detected_tabs" JSONB;
