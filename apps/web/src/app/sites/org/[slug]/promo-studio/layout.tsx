import { can } from "@pubcommand/core";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Denied } from "@/components/ui";
import { listMarketPromos } from "@/features/promo-model/market";
import { listPromos } from "@/features/promos/data";
import { loadOverrides } from "@/features/promos/insights";
import { INSIGHT_VIEWS } from "@/features/promos/insights-view";
import { getOrgContext } from "@/lib/org";
import { currentRequest } from "@/lib/request";
import { resolveName } from "../../../../../../../../modules/promo-studio/entities";

const STATUS_DOT: Record<string, string> = {
  QUEUED: "bg-[#fdb022]",
  RUNNING: "bg-[#fdb022] animate-pulse",
  FAILED: "bg-[#f04438]",
  DONE: "bg-[#12b76a]",
  NONE: "bg-line",
};

export default async function PromoAnalyzerLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const ctx = await getOrgContext(slug);
  if (ctx.kind !== "ok") notFound();
  if (!ctx.subject.entitledModuleIds.includes("promo-studio")) return <Denied title="Promo Analyzer is turned off" />;
  if (!can(ctx.subject, "promo.read", ctx.scope)) return <Denied />;
  if (!ctx.brand) return <Denied title="Add a brand in Settings → Brands first" />;
  const request = await currentRequest();
  const search = new URLSearchParams(request.search.replace(/^\?/, ""));
  const q = search.get("q") ?? "";
  // Ours (this brand's promos) or Market (the shared market library, read-only): ?scope=market or a market record.
  const segments = request.pathname.split("/");
  const market = search.get("scope") === "market" || segments[2] === "market";
  const marketBucket = search.get("bucket") === "front_end" || search.get("bucket") === "back_end" ? (search.get("bucket") as "front_end" | "back_end") : undefined;
  const [promos, overrides, marketList] = await Promise.all([
    market ? Promise.resolve([]) : listPromos(ctx.resolved.id, ctx.brand.id, q),
    loadOverrides(ctx.resolved.id, ctx.brand.id),
    listMarketPromos(market ? { query: q, bucket: marketBucket, limit: 200 } : { limit: 1 }),
  ]);
  const activeId = (segments[2] === "market" ? segments[3] : segments[2]) ?? "";
  const scopeHref = (scope: "ours" | "market", bucket?: string) => {
    const next = new URLSearchParams();
    if (scope === "market") next.set("scope", "market");
    if (q) next.set("q", q);
    if (bucket) next.set("bucket", bucket);
    const qs = next.toString();
    const path = segments[2] === "market" && scope === "ours" ? "/promo-studio" : request.pathname;
    return qs ? `${path}?${qs}` : path;
  };
  const chip = (on: boolean) => `inline-flex min-h-8 items-center rounded-full border px-3 text-xs font-semibold ${on ? "border-accent bg-accent text-white" : "border-line bg-white text-ink hover:bg-canvas"}`;

  return (
    <div className="-mx-4 -my-5 grid min-h-[calc(100vh-3.5rem)] sm:-mx-6 lg:grid-cols-[280px_minmax(0,1fr)]">
      <aside className="border-b border-line bg-white lg:border-b-0 lg:border-r">
        <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">{market ? `Market promos · ${marketList.total}` : `Past reviews · ${promos.length}`}</h2>
          <Link href="/promo-studio" className="inline-flex min-h-9 items-center rounded-md bg-accent px-3 text-xs font-semibold text-white">
            + New promo
          </Link>
        </div>
        <nav className="flex flex-wrap gap-x-3 gap-y-1 border-b border-line px-4 py-2 text-xs font-semibold" aria-label="Brand views">
          {INSIGHT_VIEWS.map(([key, label]) => (
            <Link key={key} href={`/promo-studio/${key}`} className={`inline-flex min-h-8 items-center hover:underline ${activeId === key ? "text-ink" : "text-accent"}`}>
              {label}
            </Link>
          ))}
        </nav>
        <nav className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2" aria-label="Whose promos">
          <Link href={scopeHref("ours")} className={chip(!market)} aria-current={!market ? "page" : undefined}>Ours</Link>
          <Link href={scopeHref("market")} className={chip(market)} aria-current={market ? "page" : undefined} title="Market promos captured by PubCommand staff, read-only">
            Market{market ? "" : ` ${marketList.total}`}
          </Link>
          {market ? (
            <>
              <Link href={scopeHref("market", marketBucket === "front_end" ? undefined : "front_end")} className={`text-xs hover:underline ${marketBucket === "front_end" ? "font-semibold text-ink" : "text-accent"}`}>Front-end</Link>
              <Link href={scopeHref("market", marketBucket === "back_end" ? undefined : "back_end")} className={`text-xs hover:underline ${marketBucket === "back_end" ? "font-semibold text-ink" : "text-accent"}`}>Back-end</Link>
            </>
          ) : null}
        </nav>
        <form action={request.pathname} className="border-b border-line px-3 py-2">
          {market ? <input type="hidden" name="scope" value="market" /> : null}
          {market && marketBucket ? <input type="hidden" name="bucket" value={marketBucket} /> : null}
          <input
            name="q"
            defaultValue={q}
            placeholder="Search title, publisher, guru, code"
            aria-label="Search promos"
            className="pc-control w-full text-sm"
          />
        </form>
        {market ? (
          <ul className="max-h-[40vh] overflow-y-auto lg:max-h-[calc(100vh-10rem)]">
            {marketList.items.map((promo) => (
              <li key={promo.id}>
                <Link
                  href={`/promo-studio/market/${promo.id}`}
                  className={`flex items-start gap-2 border-b border-line px-4 py-2.5 hover:bg-canvas ${activeId === promo.id ? "bg-[#eef2ff]" : ""}`}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{promo.title}</span>
                    <span className="block truncate text-xs text-muted">
                      {[promo.publisher, promo.creativeCode ?? promo.product, promo.bucket === "back_end" ? "Back-end" : promo.bucket === "front_end" ? "Front-end" : null, promo.mailMonth].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  {promo.prediction ? (
                    <span className="shrink-0 rounded-full bg-[#eef2ff] px-2 py-0.5 text-xs font-semibold capitalize text-[#1e3a8a]">{promo.prediction.band}</span>
                  ) : null}
                </Link>
              </li>
            ))}
            {marketList.items.length === 0 ? <li className="px-4 py-6 text-sm text-muted">{q || marketBucket ? "No market promos match." : "No market promos yet."}</li> : null}
          </ul>
        ) : (
        <ul className="max-h-[40vh] overflow-y-auto lg:max-h-[calc(100vh-10rem)]">
          {promos.map((promo) => (
            <li key={promo.id}>
              <Link
                href={`/promo-studio/${promo.id}`}
                className={`flex items-start gap-2 border-b border-line px-4 py-2.5 hover:bg-canvas ${activeId === promo.id ? "bg-[#eef2ff]" : ""}`}
              >
                <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${STATUS_DOT[promo.status] ?? "bg-line"}`} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">
                    {promo.isBestPerformer ? "★ " : ""}
                    {promo.title}
                  </span>
                  <span className="block truncate text-xs text-muted">
                    {promo.createdAt.toISOString().slice(0, 10)}
                    {promo.publisher ? ` · ${resolveName("publisher", promo.publisher, overrides)}` : ""}
                  </span>
                </span>
                {promo.score != null ? (
                  <span className="shrink-0 rounded-full bg-[#eef2ff] px-2 py-0.5 text-xs font-semibold text-[#1e3a8a]">{promo.score.toFixed(1)}</span>
                ) : null}
              </Link>
            </li>
          ))}
          {promos.length === 0 ? (
            <li className="px-4 py-6 text-sm text-muted">{q ? "No promos match." : "No promos yet. Upload your first one."}</li>
          ) : null}
        </ul>
        )}
      </aside>
      <section className="min-w-0 px-4 py-5 sm:px-6">{children}</section>
    </div>
  );
}
