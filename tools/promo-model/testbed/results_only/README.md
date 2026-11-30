# RESULTS ONLY

These files hold sales results (`pull`, `pull_rank`) and labelled winner and loser packs.

**Never read them from any process that builds a reader or judge prompt.** They are used only to train and test the model (`tools/promo-model/common.py`).

- `promo_key_map.csv`: promo file number → creative key, product, bucket, launch date, `pull`, `pull_rank`, row number in the `*_158.csv` files, number in `blind_leads.txt`.
- `study_sets/`: winner and loser packs (launches before 2025-07-01) used to propose the learned questions in `RUBRIC2.md`.
