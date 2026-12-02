-- One-time data fix (Stephen, 2026-12-02): the list sizes saved for 2026-12-02 were read before Agora refreshed
-- the sheet, so they are really 2026-12-01's. Lock them as 2026-12-01 (replacing that day's rows) so today can be
-- saved fresh once the sheet is updated.
-- Guard: only when every 2026-12-02 row was written before 13:00 UTC. Rows written later come from a refreshed
-- sheet (an unchanged sheet is no longer re-saved), and are then left alone. Elsewhere (CI, local) this does nothing.
DO $$
BEGIN
  PERFORM set_config('app.bypass_rls', 'on', true);
  IF EXISTS (SELECT 1 FROM pub_size_snapshots WHERE snap_date = DATE '2026-12-02')
     AND NOT EXISTS (SELECT 1 FROM pub_size_snapshots WHERE snap_date = DATE '2026-12-02' AND created_at >= TIMESTAMP '2026-12-02 13:00:00') THEN
    DELETE FROM pub_size_snapshots WHERE snap_date = DATE '2026-12-01';
    UPDATE pub_size_snapshots SET snap_date = DATE '2026-12-01' WHERE snap_date = DATE '2026-12-02';
  END IF;
END $$;
