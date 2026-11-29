import Link from "next/link";
import { notFound } from "next/navigation";
import { Denied, Flash } from "@/components/ui";
import { TableScroll } from "@/components/table-scroll";
import { trackAccess } from "@/features/trackrecord/context";
import { loadSheetTabs, saveServiceSettings, syncServiceNow } from "@/features/trackrecord/record/actions";
import { connectionPubCodes, loadConnection } from "@/features/trackrecord/record/connection";
import { brandServices } from "@/features/trackrecord/record/data";
import { ServiceSettingsForm } from "@/features/trackrecord/record/settings-form";
import { SyncState } from "@/features/trackrecord/record/ui";

export const dynamic = "force-dynamic";

const card = "space-y-3 rounded-xl border border-line bg-white p-4 sm:p-5";

export default async function PublicationSettings({ params, searchParams }: { params: Promise<{ slug: string; publicationId: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { slug, publicationId } = await params;
  const query = await searchParams;
  const access = await trackAccess("performance.write", slug);
  if (!access.ok) return <Denied title={access.error} />;
  const { scope } = access;
  const [entries, connection] = await Promise.all([brandServices(scope.organizationId, scope.brandId, { includeInactive: true }), loadConnection()]);
  const entry = entries.find((e) => e.publication.id === publicationId);
  if (!entry) notFound();
  const { publication, service } = entry;
  const codes = connectionPubCodes(connection);
  // Which publication already uses each Airtable code, so a code is not given to two publications by mistake.
  const usedBy = new Map(entries.filter((e) => e.service?.source === "AIRTABLE" && e.service.airtablePubCode && e.publication.id !== publication.id).map((e) => [e.service!.airtablePubCode!, e.publication]));
  const issues = Array.isArray(service?.lastSyncIssues) ? (service!.lastSyncIssues as { tab: string; row: number; symbol: string; reason: string }[]) : [];

  return (
    <div className="max-w-4xl space-y-4">
      <Flash error={query.error} notice={query.notice} />
      <Link href="/performance/settings" className="text-sm font-semibold text-accent">
        ← Settings
      </Link>
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-md bg-[#dbe7ff] px-2 py-1 text-xs font-bold text-[#1e3a8a]">{publication.code}</span>
        <h1 className="text-xl font-semibold [overflow-wrap:anywhere]">{publication.name}</h1>
        {service ? (
          <span className="ml-auto text-sm">
            <SyncState ok={service.lastSyncOk} at={service.lastSyncAt} message={service.lastSyncMessage} />
          </span>
        ) : null}
      </div>
      {service?.lastSyncMessage ? <p className="text-sm text-muted">Last sync: {service.lastSyncMessage}</p> : null}

      <ServiceSettingsForm action={saveServiceSettings} publication={publication} service={service} codes={codes} usedBy={usedBy} googleClientEmail={connection?.googleClientEmail ?? null} cancelHref="/performance/settings" />

      {service ? (
        <div className="flex flex-wrap gap-2">
          {service.sheetId ? (
            <form action={loadSheetTabs}>
              <input type="hidden" name="publicationId" value={publication.id} />
              <button className="inline-flex min-h-10 items-center rounded-lg border border-line bg-white px-3 text-sm font-semibold">Load tab names from the sheet</button>
            </form>
          ) : null}
          {service.source !== "NONE" ? (
            <form action={syncServiceNow}>
              <input type="hidden" name="publicationId" value={publication.id} />
              <input type="hidden" name="back" value={`/performance/settings/${publication.id}`} />
              <button className="inline-flex min-h-10 items-center rounded-lg border border-line bg-white px-3 text-sm font-semibold">Sync now</button>
            </form>
          ) : null}
        </div>
      ) : null}

      {issues.length ? (
        <section className={card}>
          <h3 className="font-semibold">Rows that need a look · {issues.length}</h3>
          <TableScroll>
            <table className="w-full min-w-[480px] text-sm">
              <thead>
                <tr className="text-left text-xs text-muted">
                  <th className="py-1 pr-3 font-medium">Tab / portfolio</th>
                  <th className="px-3 py-1 font-medium">Row</th>
                  <th className="px-3 py-1 font-medium">Symbol</th>
                  <th className="px-3 py-1 font-medium">Why</th>
                </tr>
              </thead>
              <tbody>
                {issues.slice(0, 100).map((issue, i) => (
                  <tr key={i} className="border-t border-line">
                    <td className="py-1 pr-3">{issue.tab}</td>
                    <td className="px-3 py-1">{issue.row || "—"}</td>
                    <td className="px-3 py-1">{issue.symbol}</td>
                    <td className="px-3 py-1">{issue.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        </section>
      ) : null}
    </div>
  );
}
