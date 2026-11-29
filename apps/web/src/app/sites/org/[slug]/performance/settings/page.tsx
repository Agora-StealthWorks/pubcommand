import Link from "next/link";
import { Denied, Flash } from "@/components/ui";
import { TableScroll } from "@/components/table-scroll";
import { trackAccess } from "@/features/trackrecord/context";
import { matchByPubCode } from "@/features/trackrecord/record/actions";
import { connectionPubCodes, loadConnection } from "@/features/trackrecord/record/connection";
import { brandServices, KIND_LABELS } from "@/features/trackrecord/record/data";
import { serviceTabs } from "@/features/trackrecord/record/sync";
import { minutesAgo, SourceBadge, SyncState } from "@/features/trackrecord/record/ui";

export const dynamic = "force-dynamic";

export default async function TrackRecordSettings({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { slug } = await params;
  const query = await searchParams;
  const access = await trackAccess("performance.write", slug);
  if (!access.ok) return <Denied title={access.error} />;
  const { scope } = access;
  const [entries, connection] = await Promise.all([brandServices(scope.organizationId, scope.brandId, { includeInactive: true }), loadConnection()]);
  const codes = new Set(connectionPubCodes(connection).map((c) => c.code));
  const airtableReady = Boolean(connection?.airtableBase && connection.airtableTokenEnc);

  return (
    <div className="space-y-4">
      <Flash error={query.error} notice={query.notice} />
      <div>
        <h1 className="text-xl font-semibold">Track Record settings</h1>
        <p className="text-sm text-muted">Every publication in Publication Setup. Pick where its trades come from and how its record is shown. Nothing is ever written back to Airtable or a sheet.</p>
      </div>

      <section className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-white px-4 py-3">
        <div className="min-w-0 flex-1 text-sm">
          <strong>Shared Portfolio Tracker Airtable</strong>{" "}
          <span className="text-muted">
            ·{" "}
            {airtableReady
              ? `connected by the PubCommand team${connection?.checkedAt ? ` · last read ${minutesAgo(connection.checkedAt)}` : ""} · ${codes.size} Pub Codes`
              : "not connected yet. PubCommand staff connect it once in the admin console; until then use Google Sheets."}
          </span>
        </div>
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${airtableReady ? "bg-[#ecfdf3] text-[#067647]" : "bg-canvas text-muted"}`}>{airtableReady ? "Connected" : "Not connected"}</span>
      </section>

      <section className="rounded-xl border border-line bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <h2 className="text-base font-semibold">Publications in {scope.brandName}</h2>
          {codes.size ? (
            <form action={matchByPubCode}>
              <button className="inline-flex min-h-10 items-center rounded-lg border border-line px-3 text-sm font-semibold">Match unassigned to Airtable by pub code</button>
            </form>
          ) : null}
        </div>
        {entries.length === 0 ? (
          <p className="p-4 text-sm text-muted">
            No publications yet. Add them in{" "}
            <Link href="/settings/publication-setup" className="font-semibold text-accent">
              Publication Setup
            </Link>
            .
          </p>
        ) : (
          <TableScroll>
            <table className="w-full min-w-[860px] text-sm">
              <thead>
                <tr className="bg-canvas text-left text-xs uppercase tracking-wide text-muted">
                  <th className="px-4 py-2 font-semibold">Publication</th>
                  <th className="px-3 py-2 font-semibold">Shown as</th>
                  <th className="px-3 py-2 font-semibold">Source</th>
                  <th className="px-3 py-2 font-semibold">Linked to</th>
                  <th className="px-3 py-2 font-semibold">Last sync</th>
                  <th className="relative px-4 py-2">
                    <span className="sr-only">Edit</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {entries.map(({ publication, service }) => {
                  const source = service?.source ?? "NONE";
                  const suggestion = source === "NONE" && codes.has(publication.code.toUpperCase());
                  const linked =
                    source === "AIRTABLE"
                      ? `${service?.airtablePubCode ?? "?"} in the Airtable`
                      : source === "GSHEET"
                        ? `Sheet · ${serviceTabs(service!).length} tab${serviceTabs(service!).length === 1 ? "" : "s"}`
                        : suggestion
                          ? `Airtable has ${publication.code.toUpperCase()} (same pub code)`
                          : "—";
                  return (
                    <tr key={publication.id} className={`border-t border-line ${suggestion ? "bg-[#fffaeb]" : ""}`}>
                      <td className="px-4 py-3">
                        <strong>{publication.code}</strong> · {publication.name}
                        {!publication.active ? <span className="ml-1 text-xs text-muted">(inactive)</span> : null}
                      </td>
                      <td className="px-3 py-3 text-muted">{service && source !== "NONE" ? KIND_LABELS[service.kind] : "—"}</td>
                      <td className="px-3 py-3">{service ? <SourceBadge source={source} /> : <span className="rounded-md bg-canvas px-2 py-0.5 text-xs font-semibold text-muted">Not set</span>}</td>
                      <td className={`px-3 py-3 ${suggestion ? "text-[#93370d]" : ""}`}>{linked}</td>
                      <td className="px-3 py-3">{service && source !== "NONE" ? <SyncState ok={service.lastSyncOk} at={service.lastSyncAt} message={service.lastSyncMessage} /> : <span className="text-muted">—</span>}</td>
                      <td className="px-4 py-3 text-right">
                        <Link href={`/performance/settings/${publication.id}`} className="font-semibold text-accent">
                          {service ? "Edit" : "Set up"}
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableScroll>
        )}
      </section>
    </div>
  );
}
