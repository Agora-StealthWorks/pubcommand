import { aiConfigured } from "@pubcommand/ai";
import { Badge, Button, Input, Label } from "@pubcommand/ui";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Denied, Flash } from "@/components/ui";
import { buildSiteUrl } from "@pubcommand/core";
import { rootDomain } from "@/lib/auth";
import { currentRequest } from "@/lib/request";
import { intelAccess, isConsoleScope, promoAnalyzerBlock } from "@/features/intel/context";
import { PromoAnalyzerBlockedNotice } from "@/features/intel/promo-analyzer-notice";
import { ReportingResults } from "@/features/promo-model/ui/reporting-results";
import { capturePromoTitle, NAME_NEEDED, typedPromoName } from "@/features/promo-model/capture-title";
import { assignVideoPublisher, updateVideoPromo, deleteVideo, extractVideoAction, retryVideo, sendVideoToAnalyzer } from "@/features/intel/more-actions";
import { CreativeCodeField } from "@/features/intel/creative-code-field";
import { PublisherPickerForm } from "@/features/intel/publisher-picker";
import { entitiesFor } from "@/features/intel/registry";
import { AiMissingNotice, EntityChips, ExtractionState, ExtractionView, LandingCard, TypeBadge, VideoStatusBadge, formatDate } from "@/features/intel/ui";
import { loadVideo, videoHome } from "@/features/intel/video-data";
import { shouldSwitchBrandForVideo, videoBrandId } from "@/features/intel/video-brand";
import { publisherPicker } from "@/features/intel/video-publisher";
import { AutoRefresh } from "@/features/promos/auto-refresh";
import { VideoPlayer } from "@/features/intel/video-player";
import { VIDEO_STEPS, VIDEO_STEP_LABELS, formatDuration, isCommercial, videoEmbed, videoPromoName, type VideoStep } from "../../../../../../../../../../modules/intel/index";

const SOURCE_LABELS: Record<string, string> = { captions: "the platform's captions", whisper: "Whisper speech-to-text", revai: "Rev AI speech-to-text" };

export default async function IntelVideoPage({ params, searchParams }: { params: Promise<{ slug: string; videoId: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { slug, videoId } = await params;
  const search = await searchParams;
  const access = await intelAccess("read", slug, "vidripper");
  if (!access.ok) return <Denied title={access.error} />;
  // The admin console (platform staff) opens any organization's video where it lives; another organization's video is
  // read-only here (its changes are made in that organization). Organization sites open their current brand's videos; a
  // video of another of their brands switches to that brand first (vidripper/[videoId]/brand).
  const inConsole = await isConsoleScope(access.scope);
  const home = await videoHome(access.scope, inConsole, videoId);
  if (!home) notFound();
  const scope = home.own
    ? access.scope
    : { ...access.scope, organizationId: home.organizationId, canWrite: false, brand: { ...access.scope.brand, id: home.brandId, name: home.brandName ?? "its brand" } };
  const video = await loadVideo(home.organizationId, home.brandId, videoId, { console: inConsole });
  if (!video) {
    // An organization site opens the current brand's captures only. A capture of another brand of this organization
    // (often one the extension placed by creative code) switches to that brand first, instead of "Page not found";
    // the route checks the person may use that brand. Right after a switch (?switched=1) it never goes back (no loop).
    const existsInOrganization = !inConsole && home.own && Boolean(await videoBrandId(home.organizationId, videoId));
    if (shouldSwitchBrandForVideo({ inConsole, existsInOrganization, switched: search.switched === "1" })) redirect(`/vidripper/${videoId}/brand`);
    notFound();
  }
  const request = await currentRequest();
  const ownerLink =
    !home.own && home.organizationSlug
      ? buildSiteUrl({ rootDomain: rootDomain(), requestHost: request.host, site: { kind: "org", slug: home.organizationSlug }, pathname: `/vidripper/${video.id}` })
      : null;
  const [picker, promoBlocked, entities] = await Promise.all([
    scope.canWrite ? publisherPicker(scope) : Promise.resolve(null),
    promoAnalyzerBlock(slug),
    entitiesFor(scope.organizationId, { videoId: video.id }),
  ]);
  const ai = aiConfigured();
  const capturing = video.status === "QUEUED" || video.status === "RUNNING";
  const extracting = video.extractionStatus === "QUEUED" || video.extractionStatus === "RUNNING";
  const stepIndex = video.step ? VIDEO_STEPS.indexOf(video.step as VideoStep) : -1;
  const base = `/vidripper/${video.id}`;

  return (
    <div className="min-w-0">
      <Link href="/vidripper" className="text-sm text-accent underline">
        ← Videos
      </Link>
      <div className="mt-3">
        <Flash error={search.error} notice={search.notice} />
      </div>
      {!home.own ? (
        <p className="mb-4 rounded-md border border-line bg-[#eef2ff] px-3 py-2 text-sm text-[#1e3a8a]">
          Captured in <strong>{home.organizationName}</strong>
          {home.brandName ? ` · ${home.brandName}` : ""}. You are viewing it from the console, read-only.{" "}
          {ownerLink ? (
            <a href={ownerLink} className="font-semibold underline">
              Open it in {home.organizationName} to change it
            </a>
          ) : null}
        </p>
      ) : null}

      <header className="mb-4 rounded-xl border border-line bg-white p-4">
        <div className="flex flex-wrap items-center gap-2">
          <VideoStatusBadge status={video.status} step={video.step} />
          <TypeBadge type={video.videoType} />
          {video.captureKind === "page" ? <Badge>HTML transcript page</Badge> : video.platform ? <Badge>{video.platform}</Badge> : null}
          {video.nonAgora ? <Badge>Non-Agora</Badge> : null}
          {video.durationSec ? <Badge>{formatDuration(video.durationSec)}</Badge> : null}
        </div>
        <h2 className="pc-break mt-2 text-xl font-semibold tracking-tight text-ink">{videoPromoName(video) ?? "Untitled promo"}</h2>
        {video.creativeCode ? <p className="mt-1 font-mono text-sm text-ink">Creative code {video.creativeCode}</p> : null}
        {scope.canWrite ? (
          <form action={updateVideoPromo} className="mt-3 grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,220px)_auto] sm:items-end">
            <input type="hidden" name="videoId" value={video.id} />
            <div className="min-w-0">
              <Label htmlFor="promo-name">Promo name</Label>
              <Input id="promo-name" name="promoName" defaultValue={typedPromoName(video.promoName, [video.headline, video.title]) ?? ""} placeholder="Not the headline: the name your team uses" maxLength={200} className="mt-1" />
            </div>
            <CreativeCodeField id="creative-code" defaultCode={video.creativeCode} defaultNonAgora={video.nonAgora} layout="stacked" />
            <Button type="submit" variant="secondary" size="sm" className="min-h-10">
              Save
            </Button>
          </form>
        ) : null}
        <dl className="mt-2 grid gap-1 text-sm">
          <div className="flex min-w-0 flex-wrap gap-x-2">
            <dt className="text-muted">Page</dt>
            <dd className="pc-break min-w-0">
              <a href={video.url} target="_blank" rel="noopener noreferrer nofollow" className="text-accent underline">
                {video.url}
              </a>
            </dd>
          </div>
          {video.mediaUrl && video.mediaUrl !== video.url ? (
            <div className="flex min-w-0 flex-wrap gap-x-2">
              <dt className="text-muted">Video found</dt>
              <dd className="pc-break min-w-0 text-xs">{video.mediaUrl}</dd>
            </div>
          ) : null}
          {video.uploader ? (
            <div className="flex min-w-0 flex-wrap gap-x-2">
              <dt className="text-muted">Channel</dt>
              <dd className="pc-break min-w-0">{video.uploader}</dd>
            </div>
          ) : null}
          {video.title && video.title !== videoPromoName(video) ? (
            <div className="flex min-w-0 flex-wrap gap-x-2">
              <dt className="text-muted">Video title</dt>
              <dd className="pc-break min-w-0">{video.title}</dd>
            </div>
          ) : null}
          <div className="flex flex-wrap gap-x-2">
            <dt className="text-muted">Captured</dt>
            <dd>{formatDate(video.createdAt)}</dd>
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-x-2">
            <dt className="text-muted">Publisher</dt>
            <dd className="min-w-0">
              {video.names.publisher ?? <span className="text-muted">Not set</span>}
              {video.ispyPublisherId && video.publisherMatchedBy === "website" ? <span className="ml-1 text-xs text-muted">(matched by website)</span> : null}
            </dd>
          </div>
          {video.names.brand ? (
            <div className="flex min-w-0 flex-wrap gap-x-2">
              <dt className="text-muted">Brand</dt>
              <dd className="min-w-0">{video.names.brand}</dd>
            </div>
          ) : null}
          {video.names.publicationName ? (
            <div className="flex min-w-0 flex-wrap gap-x-2">
              <dt className="text-muted">Publication</dt>
              <dd className="min-w-0">
                {video.names.publicationCode ? <strong>{video.names.publicationCode}</strong> : null}
                {video.names.publicationCode ? ` · ${video.names.publicationName}` : video.names.publicationName}
              </dd>
            </div>
          ) : null}
        </dl>
        <EntityChips entities={entities} base="/ispy/captures" />
        {scope.canWrite && picker ? (
          <PublisherPickerForm
            action={assignVideoPublisher}
            target={{ name: "videoId", value: video.id }}
            picker={picker}
            value={{ publisherId: video.ispyPublisherId, brandId: video.assignedBrandId, publicationId: video.assignedPublicationId, publicationName: video.assignedPublicationName, publicationCode: video.assignedPublicationCode }}
          />
        ) : null}
      </header>

      {capturing ? (
        <div className="mb-4 rounded-xl border border-[#fedf89] bg-[#fffaeb] p-4 text-sm text-[#93370d]">
          <p className="font-semibold">
            {video.status === "QUEUED" ? "Waiting for its turn (one capture runs at a time)" : VIDEO_STEP_LABELS[(video.step as VideoStep) ?? "page"] ?? "Capturing"} · <AutoRefresh everyMs={5000} />
          </p>
          <ol className="mt-2 flex flex-wrap gap-1 text-xs">
            {VIDEO_STEPS.filter((step) => step !== "extract").map((step, index) => (
              <li key={step} className={`rounded-full px-2 py-0.5 ${index < stepIndex ? "bg-[#abefc6] text-[#067647]" : index === stepIndex ? "bg-[#fedf89]" : "bg-white text-muted"}`}>
                {VIDEO_STEP_LABELS[step]}
              </li>
            ))}
          </ol>
        </div>
      ) : null}
      {video.status === "FAILED" ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#fecdca] bg-[#fef3f2] p-4 text-sm text-[#912018]">
          <p className="pc-break min-w-0">{video.error ?? "The capture failed."}</p>
          {scope.canWrite ? (
            <form action={retryVideo}>
              <input type="hidden" name="videoId" value={video.id} />
              <Button type="submit" variant="secondary" size="sm">
                Try again
              </Button>
            </form>
          ) : null}
        </div>
      ) : null}
      {video.status === "DONE" && video.error ? <p className="mb-4 rounded-md border border-line bg-canvas px-3 py-2 text-sm text-muted">Note: {video.error}</p> : null}

      <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <section className="min-w-0 space-y-4">
          {video.captureKind !== "page" && (video.mediaUrl || video.url) ? (
            <div className="rounded-xl border border-line bg-white p-4">
              <h3 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted">The video</h3>
              <VideoPlayer embed={videoEmbed(video.mediaUrl ?? video.url)} pageUrl={video.url} title={videoPromoName(video) ?? "Captured video"} />
            </div>
          ) : null}
          {video.pageScreenshotSize ? (
            <div className="rounded-xl border border-line bg-white p-4">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold uppercase tracking-wide text-muted">The page, as captured in the browser</h3>
                <a href={`${base}/page-shot`} target="_blank" rel="noopener noreferrer" className="text-sm text-accent underline">
                  Open full size
                </a>
              </div>
              <a href={`${base}/page-shot`} target="_blank" rel="noopener noreferrer">
                <img src={`${base}/page-shot`} alt="The top of the sales page" className="w-full rounded-md border border-line" loading="lazy" />
              </a>
              <p className="mt-1 text-xs text-muted">Sent by the VidRipper Chrome extension: the top of the page with its headline.</p>
            </div>
          ) : null}
          {video.pageShots.length ? (
            <div className="rounded-xl border border-line bg-white p-4">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold uppercase tracking-wide text-muted">Full page</h3>
                <a href={`${base}/pdf`} className="text-sm text-accent underline">
                  Download PDF
                </a>
              </div>
              <div className="max-h-[70vh] overflow-auto rounded-md border border-line bg-canvas">
                {video.pageShots.map((shot) => (
                  <img key={shot.position} src={`${base}/full-page/${shot.position}`} alt={shot.position === 0 ? "The whole page, top to bottom" : ""} width={shot.width} height={shot.height} className="block h-auto w-full" loading="lazy" />
                ))}
              </div>
              <p className="mt-1 text-xs text-muted">The whole page as it looked in the browser, taken by the PubCommand Extension.</p>
            </div>
          ) : null}
          {video.frames.length ? (
            <div className="rounded-xl border border-line bg-white p-4">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold uppercase tracking-wide text-muted">Screenshots ({video.frames.length})</h3>
                <a href={`${base}/screenshots`} className="text-sm text-accent underline">
                  Download all (.zip)
                </a>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {video.frames.map((frame) => (
                  <figure key={frame.position} className="min-w-0">
                    <a href={`${base}/frames/${frame.position}`} target="_blank" rel="noopener noreferrer" title="Open full size">
                      <img src={`${base}/frames/${frame.position}`} alt={`Screenshot at ${formatDuration(frame.atSec) || "0:00"}`} className="w-full rounded-md border border-line" loading="lazy" />
                    </a>
                    <figcaption className="mt-0.5 text-xs text-muted">{formatDuration(frame.atSec) || "0:00"}</figcaption>
                  </figure>
                ))}
              </div>
            </div>
          ) : null}
          <div className="rounded-xl border border-line bg-white p-4">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold uppercase tracking-wide text-muted">{video.captureKind === "page" ? "Copy from the page (the promo)" : "Transcript (the promo)"}</h3>
              {video.transcript ? (
                <span className="flex flex-wrap gap-3 text-sm">
                  <a href={`${base}/doc`} className="text-accent underline">
                    Download .docx
                  </a>
                  <a href={`${base}/transcript`} className="text-accent underline">
                    .txt
                  </a>
                </span>
              ) : null}
            </div>
            {video.eyebrow || video.headline || video.subhead || video.subhead2 ? (
              <div className="mb-3 rounded-md border border-line bg-canvas p-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                  Headline ·{" "}
                  {video.headlineSource === "page" ? "read from the page screenshot" : video.headlineSource === "screenshot" ? "read from the opening of the video" : "from the page text"}
                </p>
                {video.eyebrow ? <p className="pc-break mt-1 text-sm font-bold uppercase text-ink">{video.eyebrow}</p> : null}
                {video.headline ? <p className="pc-break mt-1 text-xl font-bold text-ink">{video.headline}</p> : null}
                {video.subhead ? <p className="pc-break mt-1 text-base font-bold text-ink">{video.subhead}</p> : null}
                {video.subhead2 ? <p className="pc-break mt-1 text-sm font-bold text-ink">{video.subhead2}</p> : null}
              </div>
            ) : null}
            {video.transcript ? (
              <>
                <p className="mb-2 text-xs text-muted">
                  {video.captureKind === "page"
                    ? `Copied from the page in the browser · ${video.transcript.split(/\s+/).length.toLocaleString("en-US")} words.`
                    : `From ${SOURCE_LABELS[video.transcriptSource ?? ""] ?? "the video"} · ${video.transcript.split(/\s+/).length.toLocaleString("en-US")} words. Machine transcripts can mishear names and numbers.`}
                </p>
                <div className="max-h-[60vh] overflow-auto whitespace-pre-wrap break-words rounded-md bg-canvas p-3 text-sm text-ink">{video.transcript}</div>
              </>
            ) : (
              <p className="text-sm text-muted">{capturing ? "Not ready yet." : "No transcript."}</p>
            )}
          </div>
        </section>

        <aside className="min-w-0 space-y-4">
          <div className="rounded-xl border border-line bg-white p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold uppercase tracking-wide text-muted">Extraction</h3>
              {scope.canWrite && ai && video.status === "DONE" && !extracting ? (
                <form action={extractVideoAction}>
                  <input type="hidden" name="videoId" value={video.id} />
                  <Button type="submit" variant="secondary" size="sm">
                    {video.extraction ? "Run again" : "Extract"}
                  </Button>
                </form>
              ) : null}
            </div>
            {!ai && !video.extraction && video.status === "DONE" ? <AiMissingNotice what="this video has not been extracted" /> : null}
            <ExtractionState status={video.extractionStatus} error={ai ? video.extractionError : null} />
            {video.extraction ? (
              <>
                <ExtractionView extraction={video.extraction} source="video" />
                <p className="mt-3 text-xs text-muted">
                  Read by AI ({video.extractionModel}){video.extractedAt ? ` on ${formatDate(video.extractedAt)}` : ""} from the transcript and page. Prices and names are as stated; check before reusing.
                  {isCommercial(video.extraction.type) ? " Saved to this brand's Brain." : ""}
                </p>
              </>
            ) : null}
          </div>

          <LandingCard landing={video.landing} />

          {video.reporting ? <ReportingResults result={video.reporting} showMoney compact /> : null}
          {!video.creativeCode || !video.reporting || video.stats.length ? (
            <div className="rounded-xl border border-line bg-white p-4">
              <h3 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted">{video.reporting ? "Performance import" : "Promo stats"}</h3>
              {!video.creativeCode ? (
                <p className="text-sm text-muted">Add the creative code above and this promo&apos;s results link automatically: Reporting&apos;s sales, and Promo Analyzer → Insights imports.</p>
              ) : video.stats.length ? (
                <ul className="space-y-2 text-sm">
                  {video.stats.map((row) => (
                    <li key={row.id} className="rounded-md bg-canvas p-2">
                      <p className="font-mono text-xs text-muted">
                        {row.promoCode}
                        {row.startDate ? ` · ${formatDate(row.startDate)}` : ""}
                        {row.tier ? ` · ${row.tier}` : ""}
                      </p>
                      <p className="mt-0.5 flex flex-wrap gap-x-3">
                        {row.sent != null ? <span>Sent {Math.round(row.sent).toLocaleString("en-US")}</span> : null}
                        {row.clicks != null ? <span>Clicks {Math.round(row.clicks).toLocaleString("en-US")}</span> : null}
                        {row.orders != null ? <span>Orders {Math.round(row.orders).toLocaleString("en-US")}</span> : null}
                        {row.revenue != null ? <span>Revenue ${Math.round(row.revenue).toLocaleString("en-US")}</span> : null}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted">
                  No sales for {video.creativeCode} in Reporting yet, and no Promo Analyzer → Insights import for it. Results show here as soon as either has this code (spaces and dashes are ignored).
                </p>
              )}
            </div>
          ) : null}

          <div className="rounded-xl border border-line bg-white p-4">
            <h3 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted">Promo Analyzer</h3>
            {video.promo ? (
              <p className="text-sm">
                <Link href={`/promo-studio/${video.promo.id}`} className="text-accent underline">
                  Open the full analysis
                </Link>{" "}
                <span className="text-muted">({video.promo.analysisStatus.toLowerCase()})</span>
              </p>
            ) : scope.canWrite && !promoBlocked ? (
              video.transcript.length >= 200 ? (
                <form action={sendVideoToAnalyzer} className="space-y-2">
                  <input type="hidden" name="videoId" value={video.id} />
                  <p className="text-sm text-muted">
                    Run the full copy analysis on the transcript. It is saved as a promo in {scope.brand.name}, named by its creative code (else the promo name you give it). New captures with a creative code or a name are sent automatically.
                  </p>
                  {capturePromoTitle({ creativeCode: video.creativeCode, promoName: video.promoName, headline: video.headline, notNames: [video.title] }) ? null : (
                    <>
                      <p className="rounded-md border border-line bg-[#fffbeb] px-3 py-2 text-sm text-[#92400e]">{NAME_NEEDED}</p>
                      <div className="min-w-0">
                        <Label htmlFor="send-promo-name">Promo name</Label>
                        <Input id="send-promo-name" name="promoName" required maxLength={200} placeholder="Not the headline: the name your team uses" className="mt-1" />
                      </div>
                    </>
                  )}

                  <Button type="submit" className="w-full sm:w-auto">
                    Send transcript to Promo Analyzer
                  </Button>
                </form>
              ) : (
                <p className="text-sm text-muted">Available once there is a transcript.</p>
              )
            ) : (
              promoBlocked ? <PromoAnalyzerBlockedNotice block={promoBlocked} /> : <p className="text-sm text-muted">You can view this video but not change it, so it can&apos;t be sent to Promo Analyzer.</p>
            )}
          </div>

          {scope.canWrite && !capturing ? (
            <div className="flex flex-wrap gap-2">
              {video.status === "DONE" ? (
                <form action={retryVideo}>
                  <input type="hidden" name="videoId" value={video.id} />
                  <Button type="submit" variant="secondary" size="sm">
                    Capture again
                  </Button>
                </form>
              ) : null}
              <form action={deleteVideo}>
                <input type="hidden" name="videoId" value={video.id} />
                <Button type="submit" variant="danger" size="sm">
                  Delete video
                </Button>
              </form>
            </div>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
