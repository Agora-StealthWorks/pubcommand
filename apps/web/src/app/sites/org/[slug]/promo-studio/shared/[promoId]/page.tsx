import { hasFullPlatformAccess } from "@pubcommand/core";
import { Badge } from "@pubcommand/ui";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Denied, Flash } from "@/components/ui";
import { DIRECTORY_TIER_LABELS, DIRECTORY_TIER_TONE, formatMailDate, mailDateLabel, mailedAgainText, promoTypeLabel } from "@/features/promo-model/directory-core";
import { ReportingResults } from "@/features/promo-model/ui/reporting-results";
import { loadSharedPromo } from "@/features/promo-model/shared";
import { predictedLabel, resultLabel } from "@/features/promo-model/ui/directory-view";
import { PromoRecord, resolveRecordTab } from "@/features/promo-model/ui/promo-record";
import { promoPage } from "@/features/promos/guard";
import { MissingLinksNotice } from "@/features/promo-model/ui/missing-links";
import { VisibilityLine, VisibilitySetting } from "@/features/promo-model/ui/visibility-setting";
import { readStaff } from "@/lib/auth";
import { capturedVideoFor, VideoPlayer } from "@/features/intel/video-player";
import { CONSOLE_ORG_SLUG } from "@/lib/console-workspace";
import { siteUrl } from "@/lib/request";

/** Shared promos are read-only here: the record's forms are never shown, so these never post. */
async function readOnly(): Promise<void> {
  "use server";
}

const BAND_TONE = { high: "ok", middle: "neutral", low: "warn" } as const;

/**
 * Another organization's promo, read-only: one shown to all organizations (Shared by other organizations). Grades,
 * results tier and mail date; the copy only when the owner shares it. Never revenue, never editing, drafts or scoring.
 * The admin console has no read-only limits: its old links here open the full promo record (every control).
 */
export default async function SharedPromoPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; promoId: string }>;
  searchParams: Promise<{ tab?: string; version?: string; filter?: string; error?: string; notice?: string }>;
}) {
  const { slug, promoId } = await params;
  const query = await searchParams;
  const access = await promoPage(slug, "promo.read");
  if ("denied" in access) return access.denied === "notfound" ? notFound() : <Denied title={access.denied} />;
  const { ctx } = access;
  const inConsole = ctx.resolved.slug === CONSOLE_ORG_SLUG;
  // The console opens every promo with full controls on the promo record page.
  if (inConsole) redirect(`/promo-studio/${encodeURIComponent(promoId)}${query.version ? `?version=${encodeURIComponent(query.version)}` : ""}`);
  const shared = await loadSharedPromo({ organizationId: ctx.resolved.id, console: inConsole }, promoId, query.version);
  if (!shared) notFound();
  // The viewer's own promo opens its own record.
  if (shared.owner?.organizationId === ctx.resolved.id) redirect(`/promo-studio/${promoId}`);
  const { row, view, owner } = shared;
  // A VidRipper capture's player, only when the copy is shared (the video is the copy).
  const video = view ? await capturedVideoFor(promoId, null) : null;
  const staff = inConsole ? await readStaff(ctx.auth.user.id) : null;
  const ownerHref = owner && hasFullPlatformAccess(staff?.role) ? await siteUrl({ kind: "org", slug: owner.organizationSlug }, `/promo-studio/${promoId}`) : null;
  const { tab } = resolveRecordTab(query.tab);
  // The console, for platform admins: who sees this promo (the Visibility dropdown).
  const visibility = inConsole && hasFullPlatformAccess(staff?.role) ? (row.visibility ?? null) : null;

  const facts: [string, React.ReactNode][] = [
    ["Publisher", row.publisher ?? "—"],
    ["Publication", row.publication ?? "—"],
    ["Guru", row.gurus.length ? row.gurus.join(", ") : "—"],
    ["Creative code", row.creativeCode ?? "—"],
    // Its publication's type (e.g. Back-end); the analyzer's offer format ("Mega-Bundle VSL") is the Format line.
    ["Type", promoTypeLabel(row) ?? "—"],
    ...(row.promoType && row.promoType !== promoTypeLabel(row) ? [["Format", row.promoType] as [string, React.ReactNode]] : []),
    [row.mailDate ? mailDateLabel(row.mailDate) : "Mail date", row.mailDate ? `${formatMailDate(row.mailDate.value)}${mailedAgainText(row.mailDate) ? ` (${mailedAgainText(row.mailDate)})` : ""}` : "—"],
    [
      "Result",
      row.tier ? (
        <Badge tone={DIRECTORY_TIER_TONE[row.tier]} title="Real results: how it pulled against promos sent to the same lists">
          {resultLabel({ tier: row.tier, rank: row.pull?.rank })}
        </Badge>
      ) : (
        "No result yet"
      ),
    ],
    [
      "Predicted",
      row.prediction ? (
        <Badge tone={BAND_TONE[row.prediction.band]}>
          {predictedLabel(row.prediction)}
          {row.prediction.backtest ? " · backtest" : ""}
        </Badge>
      ) : (
        "Not predicted"
      ),
    ],
  ];
  const summary = (
    <>
    <section className="rounded-xl border border-line bg-white p-4" aria-label="At a glance">
      <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
        {facts.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</dt>
            <dd className="mt-0.5 [overflow-wrap:anywhere]">{value}</dd>
          </div>
        ))}
      </dl>
      {row.tier ? <p className="mt-3 text-xs text-muted">Tier: {DIRECTORY_TIER_LABELS[row.tier]} of promos sent to the same lists. Revenue stays private to the owner.</p> : null}
    </section>
    {/* Results from Reporting without orders or revenue (those stay with the owner organization). */}
    {shared.reporting ? <ReportingResults result={shared.reporting} showMoney={inConsole} /> : null}
    </>
  );

  return (
    <div className="space-y-3">
      <p className="text-sm font-medium text-muted">
        {owner && shared.capturedByStaff && !inConsole ? (
          "Captured by the PubCommand team · read-only"
        ) : owner ? (
          <>
            {owner.organizationName} · {owner.brandName} · read-only
            {ownerHref ? (
              <>
                {" · "}
                <a href={ownerHref} className="font-semibold text-accent hover:underline">Open in {owner.organizationName}</a>
              </>
            ) : null}
          </>
        ) : (
          "Shared by another organization · read-only"
        )}
        {" · "}
        <Link href={inConsole ? "/promo-studio" : "/promo-studio?org=others"} className="text-accent hover:underline">Back to the directory</Link>
      </p>
      {inConsole ? <Flash error={query.error} notice={query.notice} /> : null}
      {visibility ? <VisibilityLine state={visibility} changeHref="#settings" /> : null}
      {inConsole && shared.missingLinks ? <MissingLinksNotice promoId={promoId} writable={false} /> : null}
      {video ? (
        <details className="rounded-xl border border-line bg-white p-4">
          <summary className="cursor-pointer text-sm font-semibold">Watch the video</summary>
          <div className="mt-3">
            <VideoPlayer embed={video.embed} pageUrl={video.pageUrl} title={row.title} />
          </div>
        </details>
      ) : null}
      {view ? (
        <PromoRecord
          view={view}
          title={row.title}
          basePath={`/promo-studio/shared/${promoId}`}
          // Review, Results and More hold the owner's private panels: never shown here.
          tab={tab === "review" || tab === "results" || tab === "more" ? "breakdown" : tab}
          query={{ version: query.version, filter: query.filter }}
          writable={false}
          actions={{ addDraft: readOnly, scoreNow: readOnly, updateBreakdown: readOnly, setPromoModelFields: readOnly }}
          downloadHref={null}
          copyLabHref={null}
          notices={summary}
          panels={{}}
        />
      ) : (
        <>
          <h1 className="pc-break text-2xl font-semibold tracking-tight">{row.title}</h1>
          {summary}
          <p className="text-sm text-muted">The organization that sent this promo does not share its copy.</p>
        </>
      )}
      {/* The promo's settings (console, platform admins only). */}
      {visibility ? (
        <section id="settings" className="scroll-mt-4 space-y-3 pt-3">
          <h2 className="font-semibold">Settings</h2>
          <VisibilitySetting promoId={promoId} state={visibility} returnTo={`/promo-studio/shared/${promoId}#settings`} />
        </section>
      ) : null}
    </div>
  );
}
