import type { JobDefinition } from "@/lib/jobs/types";
import { aggregatorCollect } from "./aggregator-collect";
import { aggregatorDigest } from "./aggregator-digest";
import { aggregatorHistory } from "./aggregator-history";
import { aggregatorTidy } from "./aggregator-tidy";
import { agentsCallsRetention } from "./agents-calls-retention";
import { agentsMcpAdvisor } from "./agents-mcp-advisor";
import { brainBookLearn } from "./brain-book-learn";
import { brainChatLearn } from "./brain-chat-learn";
import { consoleOxfordhubImport } from "./console-oxfordhub-import";
import { consolePastData } from "./console-past-data";
import { editorialBrainCatchup } from "./editorial-brain-catchup";
import { editorialCalendarSync } from "./editorial-calendar-sync";
import { editorialDraftAnalysis } from "./editorial-draft-analysis";
import { editorialSeriesExtend } from "./editorial-series-extend";
import { editorialScheduleFeed } from "./editorial-schedule-feed";
import { editorialTickerPrices } from "./editorial-ticker-prices";
import { formsMirrorRetry } from "./forms-mirror-retry";
import { formsNotifications } from "./forms-notifications";
import { formsOrphanCleanup } from "./forms-orphan-cleanup";
import { formsSchedule } from "./forms-schedule";
import { intelDigest } from "./intel-digest";
import { intelGmailSync } from "./intel-gmail-sync";
import { intelRadar } from "./intel-radar";
import { intelVideoCapture } from "./intel-video-capture";
import { ispyDigest } from "./ispy-digest";
import { ispyGmailSync } from "./ispy-gmail-sync";
import { ispyImportLegacy } from "./ispy-import-legacy";
import { ispyInboxPoll } from "./ispy-inbox-poll";
import { ispyPromoScan } from "./ispy-promo-scan";
import { ispySyncPublicationSetup } from "./ispy-sync-publication-setup";
import { ispyTrends } from "./ispy-trends";
import { emailLogCleanup } from "./email-log-cleanup";
import { jobRunsCleanup } from "./job-runs-cleanup";
import { knowledgeConflictCheck } from "./knowledge-conflict-check";
import { knowledgeIndustryLens } from "./knowledge-industry-lens";
import { knowledgeLearnUp } from "./knowledge-learn-up";
import { knowledgeVaultImport } from "./knowledge-vault-import";
import { knowledgePromoSync } from "./knowledge-promo-sync";
import { knowledgePushDown } from "./knowledge-push-down";
import { miniblogCalendarStatus } from "./miniblog-calendar-status";
import { performanceImportSync } from "./performance-import-sync";
import { performancePriceRefresh } from "./performance-price-refresh";
import { performanceRecordSync } from "./performance-record-sync";
import { performanceWeeklyReport } from "./performance-weekly-report";
import { performanceWeeklySummary } from "./performance-weekly-summary";
import { platformOrgPurge } from "./platform-org-purge";
import { promoBulkReanalyze } from "./promo-bulk-reanalyze";
import { roomsCalendarSync } from "./rooms-calendar-sync";
import { promoSheetsSync } from "./promo-sheets-sync";
import { promoModelBackfill } from "./promo-model-backfill";
import { promoModelBrain } from "./promo-model-brain";
import { promoModelCopyImport } from "./promo-model-copy-import";
import { promoModelLinkRegistry } from "./promo-model-link-registry";
import { promoModelRetitleCaptures } from "./promo-model-retitle-captures";
import { promoModelReresolveReviews } from "./promo-model-reresolve-reviews";
import { promoModelModelWatch } from "./promo-model-model-watch";
import { promoModelPlayground } from "./promo-model-playground";
import { promoModelPull } from "./promo-model-pull";
import { promoModelReteachNotes } from "./promo-model-reteach-notes";
import { promoModelScoreUnscored } from "./promo-model-score-unscored";
import { publicationsAutoMap } from "./publications-auto-map";
import { promoModelFoldPlaceholders } from "./promo-model-fold-placeholders";
import { promoModelResultsRecords } from "./promo-model-results-records";
import { publicationsBrainSync } from "./publications-brain-sync";
import { reportingMailDateBackfill } from "./reporting-mail-date-backfill";
import { reportingPubSizes } from "./reporting-pub-sizes";
import { reportingMailings } from "./reporting-mailings";
import { mailingsTeach } from "./mailings-teach";
import { liveReportingSnapshot } from "./live-reporting-snapshot";
import { reportingSalesCapture } from "./reporting-sales-capture";
import { reportingSalesHistory } from "./reporting-sales-history";
import { supportPlatformSync } from "./support-platform-sync";
import { supportPubsetupSync } from "./support-pubsetup-sync";
import { supportWebsiteSheet } from "./support-website-sheet";
import { usageCapture } from "./usage-capture";
import { usageCleanup } from "./usage-cleanup";
import { aiCallsCleanup } from "./ai-calls-cleanup";
import { usageInsights } from "./usage-insights";

/**
 * Every scheduled job. Apps add theirs here (one import + one entry each).
 * Keep the list sorted by name.
 */
// Off for now (modules/editorial/features.ts): editorialCubEmails (./editorial-cub-emails). Add it back here with
// its flag. The Calendar's Airtable sync was removed (2026-12-05).
export const JOBS: JobDefinition[] = [
  aggregatorCollect,
  aggregatorDigest,
  aggregatorHistory,
  aggregatorTidy,
  agentsCallsRetention,
  agentsMcpAdvisor,
  brainBookLearn,
  brainChatLearn,
  consoleOxfordhubImport,
  consolePastData,
  editorialBrainCatchup,
  editorialCalendarSync,
  editorialDraftAnalysis,
  editorialSeriesExtend,
  editorialScheduleFeed,
  editorialTickerPrices,
  formsMirrorRetry,
  formsNotifications,
  formsOrphanCleanup,
  formsSchedule,
  intelDigest,
  intelGmailSync,
  intelRadar,
  intelVideoCapture,
  ispyDigest,
  ispyGmailSync,
  ispyImportLegacy,
  ispyInboxPoll,
  ispyPromoScan,
  ispySyncPublicationSetup,
  ispyTrends,
  emailLogCleanup,
  jobRunsCleanup,
  knowledgeConflictCheck,
  knowledgeIndustryLens,
  knowledgeLearnUp,
  knowledgeVaultImport,
  knowledgePromoSync,
  knowledgePushDown,
  miniblogCalendarStatus,
  performanceImportSync,
  performancePriceRefresh,
  performanceRecordSync,
  performanceWeeklyReport,
  performanceWeeklySummary,
  platformOrgPurge,
  promoBulkReanalyze,
  promoModelBackfill,
  promoModelBrain,
  promoModelCopyImport,
  promoModelLinkRegistry,
  promoModelRetitleCaptures,
  promoModelReresolveReviews,
  promoModelModelWatch,
  promoModelPlayground,
  publicationsAutoMap,
  publicationsBrainSync,
  promoModelPull,
  promoModelReteachNotes,
  promoModelScoreUnscored,
  promoModelResultsRecords,
  promoModelFoldPlaceholders,
  promoSheetsSync,
  roomsCalendarSync,
  reportingMailDateBackfill,
  reportingPubSizes,
  reportingMailings,
  mailingsTeach,
  liveReportingSnapshot,
  reportingSalesCapture,
  reportingSalesHistory,
  supportPlatformSync,
  supportPubsetupSync,
  supportWebsiteSheet,
  usageCapture,
  usageCleanup,
  aiCallsCleanup,
  usageInsights,
];
