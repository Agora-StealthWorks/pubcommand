import Link from "next/link";
import { Denied, Flash } from "@/components/ui";
import { TableScroll } from "@/components/table-scroll";
import { trackAccess } from "@/features/trackrecord/context";
import { syncAllNow, syncServiceNow } from "@/features/trackrecord/record/actions";
import { brandServices, trackedEntries } from "@/features/trackrecord/record/data";
import { SourceBadge, SyncState } from "@/features/trackrecord/record/ui";

export const dynamic = "force-dynamic";

export default async function TrackRecordSync({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { slug } = await params;
  const query = await searchParams;
  const access = await trackAccess("performance.read", slug);
  if (!access.ok) return <Denied title={access.error} />;
  const { scope } = access;
  const entries = trackedEntries(await brandServices(scope.organizationId, scope.brandId, { includeInactive: true }));

  return (
    <div className="space-y-4">
      <Flash error={query.error} notice={query.notice} />
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold">Sync &amp; data checks</h1>
          <p className="text-sm text-muted">Every hour each publication is re-read from its source. Rows that could not be read are listed so someone can fix the source.</p>
        </div>
        {scope.canWrite && entries.length ? (
          <form action={syncAllNow}>
            <button className="inline-flex min-h-10 items-center rounded-lg bg-accent px-4 text-sm font-semibold text-white">Sync all now</button>
          </form>
        ) : null}
      </div>
      {entries.length === 0 ? (
        <p className="rounded-xl border border-line bg-white p-4 text-sm text-muted">
          Nothing to sync yet.{" "}
          {scope.canWrite ? (
            <Link href="/performance/settings" className="font-semibold text-accent">
              Assign a source to a publication
            </Link>
          ) : null}
        </p>
      ) : (
        <div className="space-y-3">
          {entries.map(({ publication, service }) => {
            const issues = Array.isArray(service.lastSyncIssues) ? (service.lastSyncIssues as { tab: string; row: number; symbol: string; reason: string }[]) : [];
            return (
              <section key={service.id} className="rounded-xl border border-line bg-white p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="min-w-0 flex-1 font-semibold [overflow-wrap:anywhere]">
                    {publication.code} · {publication.name}
                  </h3>
                  <SourceBadge source={service.source} />
                  <SyncState ok={service.lastSyncOk} at={service.lastSyncAt} message={service.lastSyncMessage} />
                  {scope.canWrite ? (
                    <form action={syncServiceNow}>
                      <input type="hidden" name="publicationId" value={publication.id} />
                      <input type="hidden" name="back" value="/performance/sync" />
                      <button className="inline-flex min-h-10 items-center rounded-lg border border-line px-3 text-sm font-semibold">Sync now</button>
                    </form>
                  ) : null}
                </div>
                {service.lastSyncMessage ? <p className={`mt-1 text-sm ${service.lastSyncOk === false ? "text-[#b42318]" : "text-muted"}`}>{service.lastSyncMessage}</p> : null}
                {issues.length ? (
                  <details className="mt-2">
                    <summary className="cursor-pointer text-sm font-medium text-[#93370d]">{issues.length} rows need a look</summary>
                    <TableScroll>
                      <table className="mt-2 w-full min-w-[480px] text-sm">
                        <tbody>
                          {issues.slice(0, 100).map((issue, i) => (
                            <tr key={i} className="border-t border-line">
                              <td className="py-1 pr-3">{issue.tab}</td>
                              <td className="px-3 py-1">{issue.row ? `row ${issue.row}` : ""}</td>
                              <td className="px-3 py-1">{issue.symbol}</td>
                              <td className="px-3 py-1">{issue.reason}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </TableScroll>
                  </details>
                ) : null}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
