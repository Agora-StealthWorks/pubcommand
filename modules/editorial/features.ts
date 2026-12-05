/**
 * Calendar features switched off for now (Stephen, 2026-11-20). Their code, tables and data
 * stay in place; flipping a flag to true brings the feature back (nav tab, pages, routes,
 * actions and, where noted, its job in apps/web/src/jobs/index.ts).
 *
 * Issue send stats, Analytics (with its Sends table) and What's Working have no flag: they read Reporting's
 * mailing data and show to people who can open Reporting.
 */

/** CUB Collector: /editorial/cub*, public /p/cub/* pages, Settings → Calendar → Emails. Job: editorialCubEmails. */
export const CUB_COLLECTOR_ENABLED = false;

/** Promo drafts (step 4, shipped): Settings → Calendar shows "Analyze the newest draft automatically" per stage. */
export const PROMO_DRAFTS_ENABLED = true;
