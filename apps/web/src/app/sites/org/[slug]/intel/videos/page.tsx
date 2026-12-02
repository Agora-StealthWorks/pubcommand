import { Badge, Button, Input, Label } from "@pubcommand/ui";
import Link from "next/link";
import { Denied, Flash } from "@/components/ui";
import { intelAccess, isConsoleScope } from "@/features/intel/context";
import { appOrigin } from "@/features/extension/workspaces";
import { captureVideoAction } from "@/features/intel/more-actions";
import { currentRequest } from "@/lib/request";
import { TypeBadge, VideoStatusBadge, formatDay } from "@/features/intel/ui";
import { listVideos, orgVideoSource, readVideoFilters, videoOrganizationOptions, videoPublicationOptions, videoPublisherOptions, videoQueueCounts, type VideoSource } from "@/features/intel/video-data";
import { toolStatus } from "@/features/intel/video-tools";
import { AutoRefresh } from "@/features/promos/auto-refresh";
import { formatDuration, hostOf, videoPromoName, sttConfig, sttFirst, sttLabel, videoLimits } from "../../../../../../../../../modules/intel/index";

export default async function IntelVideosPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { slug } = await params;
  const search = await searchParams;
  const access = await intelAccess("read", slug, "vidripper");
  if (!access.ok) return <Denied title={access.error} />;
  const { scope } = access;
  const filters = readVideoFilters(search);
  // The admin console (platform staff) lists every organization's videos, with an Organization filter and column.
  // Organization sites list their own brand's videos only.
  const everywhere = await isConsoleScope(scope);
  const source: VideoSource = everywhere ? { kind: "everywhere", organizationId: filters.org || null } : orgVideoSource(scope);
  const [videos, counts, publishers, publications, organizations, tools] = await Promise.all([
    listVideos(source, filters),
    videoQueueCounts(source),
    videoPublisherOptions(source),
    videoPublicationOptions(source),
    everywhere ? videoOrganizationOptions() : Promise.resolve([]),
    toolStatus(),
  ]);
  const extensionPage = `${appOrigin((await currentRequest()).host)}/extension`;
  const stt = sttConfig(process.env);
  const speechFirst = sttFirst(stt);
  const screenshots = videoLimits(process.env).frames;
  const filtered = Boolean((everywhere && filters.org) || filters.publisher || filters.publication || filters.type || filters.status || filters.q || filters.from || filters.to);
  const exportQuery = new URLSearchParams({ kind: "videos" });
  for (const [key, value] of Object.entries(filters)) if (value && key !== "org") exportQuery.set(key, value);
  const toolsMissing = !tools.ytDlp || !tools.ffmpeg;

  return (
    <div className="min-w-0">
      <Flash error={search.error} notice={search.notice} />
      {counts.queued + counts.running > 0 ? (
        <p className="mb-4 rounded-md border border-[#fedf89] bg-[#fffaeb] px-3 py-2 text-sm text-[#93370d]">
          {counts.running ? "Capturing 1 video" : "Waiting to capture"}
          {counts.queued ? ` · ${counts.queued} in the queue` : ""} · <AutoRefresh everyMs={8000} />
        </p>
      ) : null}

      <div className="mb-4 grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,340px)]">
        {scope.canWrite ? (
          <form action={captureVideoAction} className="min-w-0 rounded-xl border border-line bg-white p-4">
            <h2 className="text-base font-semibold">Capture a video</h2>
            <p className="mt-1 text-sm text-muted">
              Paste a sales page, webinar replay, YouTube, Vimeo or Wistia link. In the background we find the video, download it, transcribe it{speechFirst ? " with Rev AI" : ""}, take {screenshots}{" "}
              screenshots and run the same AI extraction as emails. The transcript is the promo: with Promo Analyzer turned on it is analyzed automatically. The video file itself is not kept.
            </p>
            <Label htmlFor="video-url" className="mt-3 block">
              Page or video URL
            </Label>
            <div className="mt-1 flex min-w-0 flex-col gap-2 sm:flex-row">
              <Input id="video-url" name="url" type="url" required placeholder="https://…" className="min-w-0 flex-1" />
              <Input id="video-code" name="creativeCode" placeholder="Creative code (optional)" aria-label="Creative code" className="min-w-0 sm:max-w-44" />
              <Button type="submit" disabled={toolsMissing}>
                Capture
              </Button>
            </div>
            <label className="mt-2 flex items-center gap-1.5 text-xs text-muted">
              <input type="checkbox" name="nonAgora" value="1" /> Non-Agora promo (no creative code)
            </label>
            <p className="mt-2 text-xs text-muted">Public pages only: private and internal addresses are refused. One capture runs at a time; long videos can take several minutes.</p>
          </form>
        ) : (
          <div className="rounded-xl border border-line bg-white p-4 text-sm text-muted">You can view captured videos. Capturing needs intel.write.</div>
        )}
        <aside className="min-w-0 rounded-xl border border-line bg-white p-4 text-sm">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-muted">How transcripts are made</h3>
          {speechFirst ? (
            <ul className="mt-2 space-y-1">
              <li>
                1. <strong>Rev AI</strong> transcribes every video.
              </li>
              <li>2. If Rev AI fails, the platform's captions are used when it has them.</li>
            </ul>
          ) : (
            <ul className="mt-2 space-y-1">
              <li>1. The platform's captions, when it has them (YouTube, many Vimeo and Wistia videos). Free.</li>
              <li>
                2. Otherwise speech-to-text: <strong>{sttLabel(stt)}</strong>
                {stt ? "." : <span className="text-muted">. Set REVAI_ACCESS_TOKEN to transcribe every video with Rev AI.</span>}
              </li>
            </ul>
          )}
          <p className="mt-3 text-xs text-muted">
            Downloader: {tools.ytDlp ? `yt-dlp ${tools.ytDlp}` : <span className="text-[#912018]">yt-dlp is not installed</span>} · {tools.ffmpeg ? "ffmpeg ready" : <span className="text-[#912018]">ffmpeg is not installed</span>}
          </p>
        </aside>
      </div>

      {scope.canWrite ? (
        <section className="mb-4 flex flex-wrap items-start justify-between gap-3 rounded-xl border border-line bg-white p-4">
          <div className="min-w-0 max-w-2xl">
            <h2 className="text-base font-semibold">PubCommand Extension for Chrome</h2>
            <p className="mt-1 text-sm text-muted">
              For pages a pasted link cannot read (Cloudflare-protected sales pages, pages behind a sign-in, players that load with a click): open the page in Chrome, click the
              PubCommand button and “Capture this page&apos;s video”. It finds the video and captures the top of the page with its headline in your own browser, into the
              organization and brand you pick. Sign in once; it works in all your organizations.
            </p>
          </div>
          <a href={extensionPage} className="inline-flex min-h-10 items-center rounded-md bg-accent px-4 text-sm font-semibold text-white">
            Get the extension
          </a>
        </section>
      ) : null}

      <form action="/vidripper" className={`mb-4 grid gap-3 rounded-xl border border-line bg-white p-4 sm:grid-cols-2 ${everywhere ? "lg:grid-cols-[minmax(0,1.4fr)_repeat(6,minmax(0,1fr))_auto]" : "lg:grid-cols-[minmax(0,1.4fr)_repeat(5,minmax(0,1fr))_auto]"}`}>
        <div className="min-w-0">
          <Label htmlFor="video-q">Search</Label>
          <Input id="video-q" name="q" defaultValue={filters.q} placeholder="Title, URL or transcript" className="mt-1" />
        </div>
        {everywhere ? (
          <div className="min-w-0">
            <Label htmlFor="video-org-filter">Organization</Label>
            <select id="video-org-filter" name="org" defaultValue={filters.org} className="pc-control mt-1 w-full">
              <option value="">All</option>
              {organizations.map((organization) => (
                <option key={organization.id} value={organization.id}>
                  {organization.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        <div className="min-w-0">
          <Label htmlFor="video-publisher-filter">Publisher</Label>
          <select id="video-publisher-filter" name="publisher" defaultValue={filters.publisher} className="pc-control mt-1 w-full">
            <option value="">All</option>
            {publishers.map((publisher) => (
              <option key={publisher.id} value={publisher.id}>
                {publisher.name}
              </option>
            ))}
            <option value="none">Not set</option>
          </select>
        </div>
        <div className="min-w-0">
          <Label htmlFor="video-publication-filter">Publication</Label>
          <select id="video-publication-filter" name="publication" defaultValue={filters.publication} className="pc-control mt-1 w-full">
            <option value="">All</option>
            {publications.map((publication) => (
              <option key={publication.id} value={publication.id}>
                {publication.label}
              </option>
            ))}
          </select>
        </div>
        <div className="min-w-0">
          <Label htmlFor="video-status">Status</Label>
          <select id="video-status" name="status" defaultValue={filters.status} className="pc-control mt-1 w-full">
            <option value="">All</option>
            <option value="QUEUED">Queued</option>
            <option value="RUNNING">Capturing</option>
            <option value="DONE">Done</option>
            <option value="FAILED">Failed</option>
          </select>
        </div>
        <div className="min-w-0">
          <Label htmlFor="video-from">From</Label>
          <Input id="video-from" name="from" type="date" defaultValue={filters.from} className="mt-1" />
        </div>
        <div className="min-w-0">
          <Label htmlFor="video-to">To</Label>
          <Input id="video-to" name="to" type="date" defaultValue={filters.to} className="mt-1" />
        </div>
        <div className="flex items-end gap-2">
          <Button type="submit" variant="secondary" className="w-full sm:w-auto">
            Filter
          </Button>
          {filtered ? (
            <Link href="/vidripper" className="inline-flex min-h-10 items-center px-2 text-sm text-muted underline">
              Clear
            </Link>
          ) : null}
        </div>
      </form>

      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted">
          {videos.length} video{videos.length === 1 ? "" : "s"}
          {filtered ? " match" : ""}
          {videos.length === 100 ? " (latest 100)" : ""}
          {everywhere ? " across every organization" : ""}
        </p>
        {/* The CSV export covers one organization's brand; the console's every-organization list has none. */}
        {everywhere ? null : (
          <a href={`/ispy/export?${exportQuery.toString()}`} className="text-sm text-accent underline">
            Export CSV
          </a>
        )}
      </div>

      {videos.length === 0 ? (
        <div className="rounded-xl border border-line bg-white p-6 text-sm text-muted">{filtered ? "No videos match these filters." : "No videos captured yet. Paste a publication's sales page or video link above."}</div>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-white">
          {videos.map((video) => (
            <li key={video.id}>
              <Link href={`/vidripper/${video.id}`} className="flex min-w-0 gap-3 px-4 py-3 hover:bg-canvas">
                <div className="hidden h-14 w-24 shrink-0 overflow-hidden rounded-md bg-canvas sm:block">
                  {video.hasThumb ? (
                    <img src={`/vidripper/${video.id}/frames/0`} alt="" className="h-full w-full object-cover" loading="lazy" />
                  ) : null}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="min-w-0 max-w-full truncate text-sm font-semibold text-ink">{videoPromoName(video) ?? hostOf(video.url) ?? video.url}</span>
                    <VideoStatusBadge status={video.status} step={video.step} />
                    <TypeBadge type={video.videoType} />
                    {video.captureKind === "page" ? <Badge>transcript page</Badge> : video.platform && video.platform !== "other" ? <Badge>{video.platform}</Badge> : null}
                    {video.captureSource === "extension" ? <Badge>extension</Badge> : null}
                    {video.durationSec ? <span className="text-xs text-muted">{formatDuration(video.durationSec)}</span> : null}
                    <span className="ml-auto shrink-0 text-xs text-muted">{formatDay(video.createdAt)}</span>
                  </div>
                  <p className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
                    {video.where ? (
                      <span className="pc-break min-w-0 font-medium text-ink" title="The organization and brand it was captured in">
                        {video.where.organization}
                        {video.where.brand ? ` · ${video.where.brand}` : ""}
                      </span>
                    ) : null}
                    <span className="pc-break min-w-0">{video.names.publisher ?? <span className="italic">No publisher set</span>}</span>
                    {video.names.publicationCode || video.names.publicationName ? <Badge>{video.names.publicationCode ?? video.names.publicationName}</Badge> : null}
                    {video.creativeCode ? <span className="rounded bg-canvas px-1.5 font-mono text-xs text-ink">Code {video.creativeCode}</span> : null}
                    {video.nonAgora ? <Badge>Non-Agora</Badge> : null}
                  </p>
                  {video.status === "FAILED" && video.error ? <p className="mt-0.5 line-clamp-2 break-words text-xs text-[#912018]">{video.error}</p> : null}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
