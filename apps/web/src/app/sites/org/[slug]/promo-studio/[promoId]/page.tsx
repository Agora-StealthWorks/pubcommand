import { brandProfile, hasFullPlatformAccess } from "@pubcommand/core";
import { Badge, Button, Input, Label } from "@pubcommand/ui";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Denied, Flash } from "@/components/ui";
import { addPromoFile, deletePromo, reanalyzePromo, removePromoFile, updatePromoDetails } from "@/features/promos/actions";
import { ComplianceTab, CubTab, HeadlineTab, OfferTab, OutlineTab, OverviewTab, SixteenWordTab, TeaseTab } from "@/features/promos/analysis-view";
import { promoPage } from "@/features/promos/guard";
import { LiveAnalysis } from "@/features/promos/live-analysis";
import { CubView, HeadlineView, OutlineView, ScoreBadges, SixteenWordView, SummaryView } from "@/features/promos/sections-view";
import { loadPromo } from "@/features/promos/data";
import { capturedVideoFor, VideoPlayer } from "@/features/intel/video-player";
import { listPackages } from "@/features/packager/data";
import { PackageTab } from "@/features/packager/views";
import { PromoDetailsFields } from "@/features/promos/details-fields";
import { bestPerformers, calibrationPoints, promoInsights, trainingPairs } from "@/features/promos/insights";
import { BestPerformers, CalibrationChart, TierBadge, fmtMoney, fmtNumber, fmtPercent } from "@/features/promos/insights-view";
import { TableScroll } from "@/components/table-scroll";
import { describeTier, enrich, percentileScore } from "../../../../../../../../../modules/promo-studio/performance";
import { BAND_LABELS, MIN_TRAINING_PAIRS, scoreVector, similarOutcomes } from "../../../../../../../../../modules/promo-studio/similar";
import type { PromoAnalysisResult } from "../../../../../../../../../modules/promo-studio/analysis";
import { parseAnalysis } from "../../../../../../../../../modules/promo-studio/parse";
import { SECTION_KEYS, SECTION_LABELS } from "../../../../../../../../../modules/promo-studio/sections";
import { analysisDigest, effectiveScorecard, isStoredV2 } from "../../../../../../../../../modules/promo-studio/stored";

import { PromoRecord, ProvenanceBox, resolveRecordTab } from "@/features/promo-model/ui/promo-record";
import { modelDisplayName } from "@/features/promo-model/provenance";
import { addDraft, linkPromoRegistryAction, loadPromoModelView, loadRegistryIndex, orgRegistry, scoreNow, setPromoModelFields, updateBreakdown } from "@/features/promo-model/ui/data";
import { pickerOptions as registryPickerOptions } from "@/features/promo-model/registry-core";
import { emptyView, legacyTabHref } from "@/features/promo-model/ui/format";
import { resolveMergedPromo, type MergedPromo } from "@/features/promo-model/dedupe";
import { loadCurrentPulls, pullFor, tierOfRank } from "@/features/promo-model/directory";
import { resultLabel } from "@/features/promo-model/ui/directory-view";
import { NOT_DRAFT_PROMO, platformTx, tenantDb } from "@pubcommand/db";
import { ownerDeleteWarning, promoScope } from "@/features/promos/record-scope";
import { CONSOLE_ORG_SLUG } from "@/lib/console-workspace";
import { normalizeCode } from "../../../../../../../../../modules/promo-studio/performance";
import { readStaff } from "@/lib/auth";
import { siteUrl } from "@/lib/request";
import { OWNER_VISIBLE, readPromoVisibility } from "@/features/promo-model/visibility";
import { VisibilityLine, VisibilitySetting } from "@/features/promo-model/ui/visibility-setting";
import { ReportingResults } from "@/features/promo-model/ui/reporting-results";
import { MissingLinksNotice, missingPromoLinks } from "@/features/promo-model/ui/missing-links";

/** Where a merged promo's link goes: the winner on this site, or on its organization's site when the viewer may open it. */
async function mergedPromoHref(
  ctx: { resolved: { id: string; slug: string }; brand: { id: string }; request: { site: { kind: string } }; memberships: { organizationId: string }[]; auth: { user?: { id: string } | null } },
  merged: MergedPromo,
): Promise<string | null> {
  const path = `/promo-studio/${merged.winnerId}`;
  // The console opens every organization's promo here.
  if (merged.organizationId === ctx.resolved.id || ctx.resolved.slug === CONSOLE_ORG_SLUG) return path;
  const member = ctx.memberships.some((m) => m.organizationId === merged.organizationId);
  const staff = ctx.auth.user ? await readStaff(ctx.auth.user.id) : null;
  if (!member && !hasFullPlatformAccess(staff?.role)) return null;
  return siteUrl({ kind: "org", slug: merged.organizationSlug }, path);
}

/** The copy review's sections (v2 analyses). CUB is no longer written; older reviews that have one still show it, read-only. */
const SECTION_TABS = [
  ["summary", "Summary"],
  ["headline", "Headline"],
  ["outline", "Outline"],
  ["sixteen", "16-Word Sales Letter"],
] as const;
/** Analyses saved before November 2026 (one JSON object) keep their own sections. */
const LEGACY_TABS = [
  ["overview", "Overview"],
  ["headline", "Headline"],
  ["outline", "Outline"],
  ["sixteen", "16-Word"],
  ["offer", "Offer"],
  ["tease", "Tease"],
  ["compliance", "Compliance"],
] as const;
const CUB_TAB = ["cub", "CUB (older review)"] as const;
const INPUT_LABEL: Record<string, string> = { pdf: "Visual PDF", "scanned-pdf": "Visual PDF (scanned)", docx: "Word (text)", text: "Text" };

function kb(size: number) {
  return size > 1024 * 1024 ? `${(size / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(size / 1024))} KB`;
}

/**
 * The promo record page: the promo's headline and prediction, its versions, and tabs. The admin console re-exports it
 * and opens ANY organization's promo here with every control (promos/record-scope.ts): the page reads and the forms
 * change the promo in its owning organization and brand.
 */
export default async function PromoPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; promoId: string }>;
  searchParams: Promise<{
    tab?: string; section?: string; version?: string; filter?: string; edit?: string; error?: string; notice?: string;
    /** Registry pickers: ?links=1&publisherId=&publicationId=&guruId=&rq= */
    links?: string; publisherId?: string; publicationId?: string; guruId?: string | string[]; rq?: string;
  }>;
}) {
  const { slug, promoId } = await params;
  const query = await searchParams;
  // Documents, Package, Copy, Details, Training and History are sections of More now: old ?tab= links land there.
  const moved = legacyTabHref(`/promo-studio/${promoId}`, { ...query, guruId: undefined });
  if (moved) redirect(moved);
  const access = await promoPage(slug);
  if ("denied" in access) {
    if (access.denied === "notfound") notFound();
    return <Denied title={access.denied} />;
  }
  const { ctx, writable } = access;
  const inConsole = ctx.resolved.slug === CONSOLE_ORG_SLUG;
  // Where the promo lives: this organization, or in the console the promo's owning organization and brand.
  const scope = await promoScope(ctx, promoId);
  const orgId = scope?.organizationId ?? ctx.resolved.id;
  const brand = scope?.brand ?? ctx.brand;
  // An organization never opens a "Platform admins only" promo, its own included; the console opens every promo.
  const loaded = scope ? await loadPromo(orgId, brand.id, promoId, { console: inConsole }) : null;
  if (!loaded) {
    // A promo of another brand of this organization (Our promos lists every brand): switch to its brand and open it.
    if (!inConsole && /^[0-9a-f-]{36}$/i.test(promoId)) {
      const otherBrand = await tenantDb(ctx.resolved.id).promo.findFirst({ where: { ...NOT_DRAFT_PROMO, id: promoId, deletedAt: null, mergedIntoId: null, AND: [OWNER_VISIBLE] }, select: { brandId: true } });
      const limited = "membershipBrandId" in ctx.subject ? ctx.subject.membershipBrandId : null;
      if (otherBrand && otherBrand.brandId !== ctx.brand.id && (!limited || limited === otherBrand.brandId)) redirect(`/promo-studio/${promoId}/brand`);
    }
    // A duplicate folded into another promo: its old links lead to the surviving promo.
    const merged = await resolveMergedPromo(promoId);
    if (!merged) notFound();
    const href = await mergedPromoHref(ctx, merged);
    if (href) redirect(href);
    return <Denied title="This promo was merged into another promo" />;
  }
  const { promo, current, history, files } = loaded;
  const busy = promo.analysisStatus === "QUEUED" || promo.analysisStatus === "RUNNING";
  const v2 = current && isStoredV2(current.result) ? current.result : null;
  const legacy = current && !v2 ? (current.result as PromoAnalysisResult) : null;
  const parsed = v2 ? parseAnalysis(v2.sections) : null;
  const card = v2 ? effectiveScorecard(v2) : null;
  const digest = current ? analysisDigest(current.result, brand.name) : null;
  const { tab, section: askedSection } = resolveRecordTab(query.tab, query.section);
  const hasOldCub = Boolean(v2?.sections.CUB?.trim()) || Boolean(legacy?.cub?.length);
  const baseSections: readonly (readonly [string, string])[] = busy ? [["live", "Analysis (live)"]] : v2 ? SECTION_TABS : legacy ? LEGACY_TABS : [];
  const reviewSections: readonly (readonly [string, string])[] = !busy && hasOldCub ? [...baseSections, CUB_TAB] : baseSections;
  const section = reviewSections.some(([key]) => key === askedSection) ? askedSection! : (reviewSections[0]?.[0] ?? null);
  // The console, for platform admins: the Visibility setting (More → Details) and a read-only line in the header.
  const visibility = inConsole && hasFullPlatformAccess((await readStaff(ctx.auth.user.id))?.role) ? await readPromoVisibility(promo.id) : null;
  // The console on another organization's promo: whose it is (every change here is made in that organization's record).
  const owner = inConsole && orgId !== ctx.resolved.id
    ? await platformTx((tx) => tx.organization.findUnique({ where: { id: orgId }, select: { name: true } }))
    : null;
  // The console deleting a promo it does not own (another organization's, or a market promo) confirms the owner first.
  const deleteWarning = ownerDeleteWarning({ console: inConsole, ownerName: owner?.name ?? null, market: promo.ownership === "external" });
  const [packages, insights, view] = await Promise.all([
    tab === "more" ? listPackages(orgId, promo.id) : Promise.resolve([]),
    promoInsights(orgId, brand.id, promo.id, { console: inConsole }),
    loadPromoModelView(orgId, brand.id, promo.id, query.version),
  ]);
  // The registry pickers (editing the promo's publisher, publication and gurus): options cascade from the query.
  const editingLinks = writable && query.links === "1" && tab === "breakdown";
  const registryPicker = editingLinks && view
    ? (() => {
        const asked = (key: "publisherId" | "publicationId") => (query[key] !== undefined ? query[key]! : null);
        const askedGurus = query.guruId === undefined ? null : Array.isArray(query.guruId) ? query.guruId : [query.guruId];
        const guruIds = askedGurus ?? view.registry?.gurus.map((g) => g.id) ?? [];
        const selection = {
          publisherId: asked("publisherId") ?? view.registry?.publisher?.id ?? "",
          publicationId: asked("publicationId") ?? (query.publisherId !== undefined ? "" : (view.registry?.publication?.id ?? "")),
          guruIds,
        };
        return { selection, q: (query.rq ?? "").slice(0, 100), guruIds };
      })()
    : null;
  // Only registry records the owner organization may see (no other organization's hidden publishers), in the console too.
  const pickerIndex = registryPicker ? orgRegistry(await loadRegistryIndex(), orgId) : null;
  const perf = insights.performance.find((row) => row.tier) ?? insights.performance[0] ?? null;
  const similar = tab === "results" ? similarOutcomes({ id: promo.id, vector: scoreVector(digest?.scores), promoType: promo.promoType }, await trainingPairs(orgId, brand.id)) : null;
  const [calibration, gallery] = tab === "more" ? await Promise.all([calibrationPoints(orgId, brand.id), bestPerformers(orgId, brand.id)]) : [[], []];
  // Real results: Reporting's same-list pull for a promo with Reporting sales; the Performance import only as the fallback.
  const realScore = promo.performanceScore ?? (insights.reporting ? percentileScore(insights.reporting.pull?.rank ?? null) : perf?.tier ? percentileScore(perf.percentile) : null);
  const fk = promo.fkReadingEase != null && promo.fkGradeLevel != null ? { ease: promo.fkReadingEase, grade: promo.fkGradeLevel } : null;
  const attribution = v2?.matches.length && digest ? { publisher: digest.detected.publisher, names: v2.matches.map((m) => m.name).join(", ") } : null;
  const shownLegacyTab = legacy && !busy && tab === "review" ? section : null;
  const newest = history[0] ?? null;
  // The newest run stopped early and an earlier complete review is still the current one.
  const keptEarlier = Boolean(newest?.incomplete && current && newest.id !== current.id);
  // The uploaded original (a pasted promo has none) and the copy as a Word transcript with its headline on top.
  // The promo's own upload, else the newest draft's uploaded file (files are oldest first).
  const original = files.find((file) => file.kind === "source") ?? [...files].reverse().find((file) => file.kind === "draft_source") ?? null;
  const downloads = [
    ...(original ? [{ label: "Original file", href: `/promo-studio/${promo.id}/files/${original.id}` }] : []),
    ...(promo.sourceText.trim() ? [{ label: "Transcript (Word)", href: `/promo-studio/${promo.id}/transcript` }] : []),
  ];
  // A VidRipper capture plays above its transcript in More → Copy.
  const capturedVideo = tab === "more" ? await capturedVideoFor(promo.id, promo.source) : null;
  const reviewHref = (key: string) => `/promo-studio/${promo.id}?tab=review&section=${key}`;

  const review = (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-semibold">Copy review</h2>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted">
            {legacy && promo.effectivenessScore != null ? <span>Score {promo.effectivenessScore.toFixed(1)}/10</span> : null}
            {legacy && promo.fkReadingEase != null ? (
              <span title="Flesch reading ease (higher is easier) and grade level">Reading ease {promo.fkReadingEase} (grade {promo.fkGradeLevel})</span>
            ) : null}
            {!legacy ? <ScoreBadges final={busy ? null : promo.effectivenessScore} fk={fk} inputLabel={INPUT_LABEL[promo.inputType] ?? promo.inputType} /> : null}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {current && !busy ? (
            <a href={`/promo-studio/${promo.id}/export`} className="inline-flex min-h-11 items-center rounded-md border border-line bg-white px-3 text-sm font-semibold hover:bg-canvas">
              Export Word
            </a>
          ) : null}
          {v2 && !busy ? (
            <a href={`/promo-studio/${promo.id}/export?format=md`} className="inline-flex min-h-11 items-center rounded-md border border-line bg-white px-3 text-sm font-semibold hover:bg-canvas">
              Markdown
            </a>
          ) : null}
          {writable && !busy ? (
            <form action={reanalyzePromo}>
              <input type="hidden" name="promoId" value={promo.id} />
              <Button type="submit" variant="secondary">
                {current ? "Re-analyze" : "Analyze"}
              </Button>
            </form>
          ) : null}
        </div>
      </div>
      {promo.analysisStatus === "FAILED" && promo.analysisError ? (
        <p className="rounded-md border border-[#fecdca] bg-[#fef3f2] px-3 py-2 text-sm text-[#912018]">Analysis failed: {promo.analysisError}</p>
      ) : null}
      {promo.analysisStatus === "DONE" && promo.analysisError && !keptEarlier ? (
        <p className="rounded-md border border-[#fedf89] bg-[#fffaeb] px-3 py-2 text-sm text-[#93370d]">{promo.analysisError}</p>
      ) : null}
      {keptEarlier && !busy && current ? (
        <p className="rounded-md border border-[#fedf89] bg-[#fffaeb] px-3 py-2 text-sm text-[#93370d]">
          The latest run (version {newest!.version}) stopped early: the AI ran out of room. You are seeing version {current.version}.{" "}
          <Link href={`/promo-studio/${promo.id}?tab=more#history`} className="font-semibold underline">See what it finished</Link>
        </p>
      ) : null}
      {reviewSections.length > 1 ? (
        <nav className="flex flex-wrap gap-1" aria-label="Review sections">
          {reviewSections.map(([key, label]) => (
            <Link
              key={key}
              href={reviewHref(key)}
              aria-current={key === section ? "true" : undefined}
              className={`inline-flex min-h-9 items-center rounded-full border px-3 text-xs font-semibold ${key === section ? "border-accent bg-[#dbe7ff] text-[#1e3a8a]" : "border-line bg-white text-muted hover:text-ink"}`}
            >
              {label}
              {key === "compliance" && legacy?.compliance.length ? <span className="ml-1 rounded-full bg-[#fee4e2] px-1.5 text-[#912018]">{legacy.compliance.length}</span> : null}
            </Link>
          ))}
        </nav>
      ) : null}
      {current && !busy ? <ProvenanceBox review={modelDisplayName(current.model)} /> : null}
      {!current && !busy ? <p className="rounded-lg border border-line bg-white p-5 text-sm text-muted">Not reviewed yet.</p> : null}

      {busy ? (
        <LiveAnalysis
          promoId={promo.id}
          initial={{ status: promo.analysisStatus, error: promo.analysisError, text: promo.analysisLive ?? "", startedAt: promo.analysisStartedAt?.toISOString() ?? null }}
        />
      ) : null}

      {v2 && parsed && card && !busy && section === "summary" ? (
        <SummaryView parsed={parsed} card={card} calibrated={card.calibrated} attribution={attribution} missing={v2.incomplete.map((key) => SECTION_LABELS[key])} />
      ) : null}
      {v2 && parsed && !busy && section === "headline" ? <HeadlineView headline={parsed.headline} /> : null}
      {v2 && parsed && !busy && section === "outline" ? <OutlineView outline={parsed.outline} /> : null}
      {v2 && parsed && !busy && section === "sixteen" ? <SixteenWordView sixteen={parsed.sixteenWord} /> : null}
      {v2 && parsed && !busy && section === "cub" ? <CubView flags={parsed.cub} raw={v2.sections.CUB ?? ""} sourceText={promo.sourceText} /> : null}

      {legacy && shownLegacyTab === "overview" ? <OverviewTab result={legacy} score={promo.effectivenessScore} /> : null}
      {legacy && shownLegacyTab === "headline" ? <HeadlineTab result={legacy} /> : null}
      {legacy && shownLegacyTab === "outline" ? <OutlineTab result={legacy} /> : null}
      {legacy && shownLegacyTab === "sixteen" ? <SixteenWordTab result={legacy} /> : null}
      {legacy && shownLegacyTab === "cub" ? <CubTab result={legacy} sourceText={promo.sourceText} /> : null}
      {legacy && shownLegacyTab === "offer" ? <OfferTab result={legacy} /> : null}
      {legacy && shownLegacyTab === "tease" ? <TeaseTab result={legacy} /> : null}
      {legacy && shownLegacyTab === "compliance" ? <ComplianceTab result={legacy} rules={brandProfile(brand).complianceRules} /> : null}
    </div>
  );

  // No copy yet (a record made from Reporting results): "Copy needed", with the real result when there is one.
  const copyNeeded = !promo.sourceText.trim() && !(view?.versions.length ?? 0)
    ? await (async () => {
        const key = view?.creativeCode ? normalizeCode(view.creativeCode) : null;
        const pull = key ? pullFor(await loadCurrentPulls([key]), key, view?.bucket ?? null) : null;
        const tier = tierOfRank(pull?.rank);
        return {
          result: pull && tier ? `Real result: ${resultLabel({ tier, rank: pull.rank })}, against promos sent to the same ${pull.lists} lists (measured ${pull.measured}).` : null,
        };
      })()
    : null;

  return (
    <PromoRecord
      copyNeeded={copyNeeded}
      view={view ?? emptyView(promo.id)}
      title={promo.title}
      basePath={`/promo-studio/${promo.id}`}
      tab={tab}
      query={query}
      writable={writable}
      actions={{ addDraft, scoreNow, updateBreakdown, setPromoModelFields, linkRegistry: linkPromoRegistryAction }}
      registryPicker={registryPicker && pickerIndex ? { options: registryPickerOptions(pickerIndex, registryPicker.selection, registryPicker.q), guruIds: registryPicker.guruIds, q: registryPicker.q } : null}
      downloadHref={current && !busy ? `/promo-studio/${promo.id}/export` : null}
      downloads={downloads}
      copyLabHref={null}
      tabCounts={{ files: files.length }}
      chips={
        <>
          {promo.isBestPerformer ? <span title="Best performer">★ Best performer</span> : null}
          {/* Publisher, publication and gurus come from the Publications registry (PromoRecord shows them). The old
              Performance-sheet tier ("Middle 35%") is not shown here: next to the Promo Model's prediction it read as a
              second, contradicting grade. It stays under Results → Real-world results. */}
          {/* The promo's type is its publication's type (the header badge). The analyzer's offer format ("Mega-Bundle VSL")
              is a secondary detail, never shown as its type. */}
          {promo.promoType && promo.promoType.toLowerCase().replace(/[^a-z]/g, "") !== view?.bucket?.replace("_", "") ? (
            <span className="text-xs" title="The offer format the analysis found">Format: {promo.promoType}</span>
          ) : null}
          {promo.promoStatus ? <Badge>{promo.promoStatus}</Badge> : null}
        </>
      }
      notices={
        <>
          <Flash error={query.error} notice={query.notice} />
          {owner ? (
            <p className="text-sm text-muted">
              {owner.name} · {brand.name} · you can change anything here: every change is made in {owner.name}&apos;s record and logged for both.
            </p>
          ) : null}
          {inConsole ? (
            <p className="text-xs text-muted">
              Duplicates and merges: <Link href="/promo-model/duplicates" className="text-accent hover:underline">Promo model → Duplicates</Link>.
            </p>
          ) : null}
          {visibility ? <VisibilityLine state={visibility} changeHref={`/promo-studio/${promo.id}?tab=more#visibility`} /> : null}
          {view && missingPromoLinks(view.registry) ? <MissingLinksNotice promoId={promo.id} writable={writable} /> : null}
        </>
      }
      panels={{
        review,
        package: <PackageTab promoId={promo.id} packages={packages} writable={writable} analyzed={Boolean(current)} />,
        results: (
          <div className="space-y-4">
            {insights.reporting ? <ReportingResults result={insights.reporting} showMoney /> : (
            <section className="rounded-xl border border-line bg-white p-5">
              <h2 className="font-semibold">Real-world results</h2>
              {insights.performance.length ? (
                <div className="mt-3 space-y-4">
                  {insights.performance.map((row) => {
                    const e = enrich(row);
                    return (
                      <div key={row.id} className="space-y-2">
                        <div className="flex flex-wrap items-center gap-2 text-sm">
                          <span className="font-mono text-xs">{row.promoCode}</span>
                          <TierBadge tier={row.tier} />
                          <span className="text-muted">{describeTier(row)}</span>
                        </div>
                        <TableScroll>
                          <table className="w-full min-w-[560px] text-sm">
                            <thead className="bg-canvas text-left text-xs text-muted">
                              <tr>{["Sent", "Clicks", "Orders", "Revenue", "Cost", "Click rate", "Conv.", "Rev / 1K sent", "ROI"].map((h) => <th key={h} className="px-3 py-2">{h}</th>)}</tr>
                            </thead>
                            <tbody>
                              <tr className="tabular-nums">
                                <td className="px-3 py-2">{fmtNumber(row.sent)}</td>
                                <td className="px-3 py-2">{fmtNumber(row.clicks)}</td>
                                <td className="px-3 py-2">{fmtNumber(row.orders)}</td>
                                <td className="px-3 py-2">{fmtMoney(row.revenue)}</td>
                                <td className="px-3 py-2">{fmtMoney(row.cost)}</td>
                                <td className="px-3 py-2">{fmtPercent(e.clickRate, 2)}</td>
                                <td className="px-3 py-2">{fmtPercent(e.conversion, 2)}</td>
                                <td className="px-3 py-2">{fmtMoney(e.revenuePerThousand)}</td>
                                <td className="px-3 py-2">{fmtPercent(e.roi, 0)}</td>
                              </tr>
                            </tbody>
                          </table>
                        </TableScroll>
                        <p className="text-xs text-muted">
                          {row.startDate ? `${row.startDate.toISOString().slice(0, 10)}${row.endDate ? ` → ${row.endDate.toISOString().slice(0, 10)}` : ""} · ` : ""}
                          Percentile score {percentileScore(row.percentile) ?? "—"}/10 (1 + 9 × percentile). Tiers are statistics within this promo type, not grades.
                        </p>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="mt-2 space-y-2 text-sm text-muted">
                  <p>
                    {promo.promoCode
                      ? `Reporting has no sales for code ${promo.promoCode} yet. Results appear here by themselves once it sells.`
                      : "Add this promo's creative code (as in Reporting) and its results and Mail date come from Reporting by themselves."}
                  </p>
                  {writable && !promo.promoCode ? (
                    <form action={setPromoModelFields} className="flex max-w-md flex-wrap items-end gap-2">
                      <input type="hidden" name="promoId" value={promo.id} />
                      <input type="hidden" name="returnTab" value="results" />
                      <div className="min-w-0 flex-1">
                        <Label htmlFor="results-creative">Creative code</Label>
                        <Input id="results-creative" name="creativeCode" required maxLength={60} placeholder="e.g. TPU UNICORN - 1" />
                      </div>
                      <Button type="submit" variant="secondary">Add creative code</Button>
                    </form>
                  ) : null}
                  <p className="text-xs">
                    Publications that do not report through Reporting can still import results on the{" "}
                    <Link href="/promo-studio/performance" className="text-accent hover:underline">Performance</Link> page.
                  </p>
                </div>
              )}
            </section>
            )}
            <section className="rounded-xl border border-line bg-white p-5">
              <h2 className="font-semibold">Similar-promo outcomes</h2>
              {similar?.shown ? (
                <div className="mt-2 space-y-3 text-sm">
                  <p>
                    {similar.agreement.count} of the {similar.agreement.k} promos with the closest copy profile landed in the{" "}
                    <strong>{BAND_LABELS[similar.band]}</strong> real-world band.
                  </p>
                  <ul className="divide-y divide-line">
                    {similar.neighbours.map((n) => (
                      <li key={n.id} className="flex flex-wrap justify-between gap-2 py-2">
                        <Link href={`/promo-studio/${n.id}?tab=results`} className="pc-break text-accent hover:underline">{n.title}</Link>
                        <span className="text-muted">real {n.outcome} · distance {n.distance}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="text-xs text-muted">
                    From {similar.pairs} promos with real results. On this data the method is right {Math.round(similar.accuracy * 100)}% of the time against{" "}
                    {Math.round(similar.baseRate * 100)}% for always guessing the commonest band. Copy is only part of results; list, offer, price and timing are not modeled.
                  </p>
                </div>
              ) : (
                <p className="mt-2 text-sm text-muted">{similar?.reason ?? `Shown once ${MIN_TRAINING_PAIRS} promos have results.`}</p>
              )}
            </section>
          </div>
        ),
        copy: (
          <section className="rounded-xl border border-line bg-white p-5">
            {capturedVideo ? (
              <div className="mb-4">
                <VideoPlayer embed={capturedVideo.embed} pageUrl={capturedVideo.pageUrl} title={promo.title} />
              </div>
            ) : null}
            {downloads.length ? (
              <div className="mb-4 flex flex-wrap gap-2">
                {downloads.map((d) => (
                  <a key={d.href} href={d.href} className="inline-flex min-h-11 items-center rounded-md border border-line bg-white px-3 text-sm font-semibold hover:bg-canvas">
                    Download: {d.label}
                  </a>
                ))}
              </div>
            ) : null}
            {promo.sourceText ? (
              <div className="max-h-[75vh] overflow-y-auto whitespace-pre-wrap text-sm leading-7">{promo.sourceText}</div>
            ) : (
              <p className="text-sm text-muted">Scanned PDF — the AI reads the file directly. Use the Original file button above.</p>
            )}
          </section>
        ),
        details: (
          <div className="space-y-4">
          {visibility ? <VisibilitySetting promoId={promo.id} state={visibility} returnTo={`/promo-studio/${promo.id}?tab=more#visibility`} /> : null}
          {writable ? (
            <form action={updatePromoDetails} className="max-w-3xl space-y-4 rounded-xl border border-line bg-white p-5">
              <input type="hidden" name="promoId" value={promo.id} />
              <div>
                <Label htmlFor="title">Title</Label>
                <Input id="title" name="title" defaultValue={promo.title} maxLength={200} />
              </div>
              <p className="text-xs text-muted">
                Publisher, publication and gurus:{" "}
                <a href={`/promo-studio/${promo.id}?tab=breakdown&links=1#registry`} className="font-semibold text-accent hover:underline">
                  change them on the Breakdown tab
                </a>
                .
              </p>
              <PromoDetailsFields values={promo} />
              <Button type="submit">Save details</Button>
            </form>
          ) : (
            <p className="text-sm text-muted">You can't edit details.</p>
          )}
          </div>
        ),
        files: (
          <section className="max-w-3xl space-y-4 rounded-xl border border-line bg-white p-5">
            <ul className="divide-y divide-line">
              {files.map((file) => (
                <li key={file.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <a href={`/promo-studio/${promo.id}/files/${file.id}`} className="pc-break font-medium text-accent hover:underline">
                    {file.filename}
                  </a>
                  <span className="flex items-center gap-3 text-muted">
                    {file.kind === "source" ? <Badge tone="accent">Original</Badge> : file.category ? <Badge>{file.category}</Badge> : null}
                    {kb(file.size)}
                    {writable && file.kind !== "source" ? (
                      <form action={removePromoFile}>
                        <input type="hidden" name="promoId" value={promo.id} />
                        <input type="hidden" name="fileId" value={file.id} />
                        <button className="text-[#b42318] hover:underline">Remove</button>
                      </form>
                    ) : null}
                  </span>
                </li>
              ))}
              {files.length === 0 ? <li className="py-2 text-sm text-muted">No documents. Pasted promos have no original.</li> : null}
            </ul>
            {writable ? (
              <form action={addPromoFile} className="space-y-3 border-t border-line pt-4">
                <input type="hidden" name="promoId" value={promo.id} />
                <p className="text-sm font-semibold">Add a supporting file</p>
                <div className="grid gap-3 sm:grid-cols-[1fr_200px]">
                  <input name="file" type="file" className="text-sm" required />
                  <select name="category" className="pc-control" defaultValue="Order form">
                    {["Order form", "Email", "Ad", "Landing page", "Research", "Results", "Other"].map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <Button type="submit" variant="secondary">Upload</Button>
              </form>
            ) : null}
          </section>
        ),
        training: (
          <div className="space-y-4">
          <div className="grid max-w-3xl grid-cols-3 gap-2 text-center">
            {[["AI score", promo.effectivenessScore], ["Your score", promo.myScore], ["Real world", realScore]].map(([label, value]) => (
              <div key={label as string} className="rounded-xl border border-line bg-white px-2 py-3">
                <p className="text-xl font-semibold">{typeof value === "number" ? value.toFixed(1) : "—"}</p>
                <p className="text-[11px] text-muted">{label as string}</p>
              </div>
            ))}
          </div>
          <section className="max-w-3xl space-y-2 rounded-xl border border-line bg-white p-5 text-sm">
            <p className="text-muted">
              Results now come from sales automatically: about 30 days after a promo mails, its same-list pull is measured from
              Reporting and checked against the prediction. Manual scores are no longer needed and no longer change reviews. The values
              below are kept as history.
            </p>
            <p>Best performer: {promo.isBestPerformer ? "yes" : "no"}</p>
            {promo.trainingNotes ? <p className="whitespace-pre-wrap text-muted">Notes: {promo.trainingNotes}</p> : null}
          </section>
          <section className="rounded-xl border border-line bg-white p-5">
            <h2 className="mb-3 font-semibold">Calibration for {brand.name}</h2>
            <CalibrationChart points={calibration} highlightId={promo.id} />
          </section>
          <section className="space-y-3">
            <h2 className="font-semibold">Best performers</h2>
            <BestPerformers items={gallery} />
          </section>
          </div>
        ),
        history: (
          <section className="max-w-3xl space-y-4 rounded-xl border border-line bg-white p-5">
            <ul className="divide-y divide-line text-sm">
              {history.map((run) => (
                <li key={run.id} className="py-2">
                  <div className="flex flex-wrap justify-between gap-2">
                    <span className="flex flex-wrap items-center gap-2">
                      Version {run.version} · {run.createdAt.toISOString().slice(0, 16).replace("T", " ")} UTC
                      {current?.id === run.id ? <Badge tone="accent">Current</Badge> : null}
                      {run.incomplete ? <Badge tone="warn">Incomplete</Badge> : null}
                    </span>
                    <span className="text-muted">
                      {run.score != null ? `${run.score.toFixed(1)}/10 · ` : ""}
                      {run.model}
                    </span>
                  </div>
                  {run.partial ? (
                    <details className="mt-2 rounded-lg border border-line bg-canvas px-3 py-2">
                      <summary className="cursor-pointer text-xs font-semibold">
                        Stopped early. Finished: {SECTION_KEYS.filter((k) => !run.partial!.missing.includes(k)).map((k) => SECTION_LABELS[k]).join(", ") || "nothing"}
                      </summary>
                      {SECTION_KEYS.filter((k) => run.partial!.sections[k] && !run.partial!.missing.includes(k)).map((k) => (
                        <div key={k} className="mt-2">
                          <p className="text-xs font-semibold uppercase tracking-wider text-muted">{SECTION_LABELS[k]}</p>
                          <pre className="pc-break mt-1 max-h-60 overflow-y-auto whitespace-pre-wrap font-sans text-xs leading-5">{run.partial!.sections[k]}</pre>
                        </div>
                      ))}
                    </details>
                  ) : null}
                </li>
              ))}
              {history.length === 0 ? <li className="py-2 text-muted">Not analyzed yet.</li> : null}
            </ul>
            <p className="text-xs text-muted">
              Uploaded {promo.createdAt.toISOString().slice(0, 10)} · {promo.inputType}
              {promo.filename ? ` · ${promo.filename}` : ""}
            </p>
            {writable ? (
              <form action={deletePromo} className="border-t border-line pt-4">
                <input type="hidden" name="promoId" value={promo.id} />
                {deleteWarning ? (
                  <label className="mb-3 flex items-start gap-2 text-sm">
                    <input type="checkbox" name="confirmOwner" required className="mt-1" />
                    <span>{deleteWarning}</span>
                  </label>
                ) : null}
                <Button type="submit" variant="danger">Delete promo</Button>
              </form>
            ) : null}
          </section>
        ),
      }}
    />
  );
}
