import { buildSiteUrl, PLATFORM_PERMISSIONS, platformCan } from "@pubcommand/core";
import Link from "next/link";
import { rawPrisma } from "@pubcommand/db";
import { Denied, Flash, PageHeader } from "@/components/ui";
import { TableScroll } from "@/components/table-scroll";
import { readSession, readStaff, rootDomain } from "@/lib/auth";
import { currentRequest } from "@/lib/request";
import { connectionPubCodes, DEFAULT_TABLES, loadConnection } from "@/features/trackrecord/record/connection";
import { trackRecordBrandIds } from "@/features/trackrecord/record/scope";
import { KIND_LABELS, pct, signedPct, toneClass } from "@/features/trackrecord/record/data";
import { minutesAgo, SourceBadge, SyncState } from "@/features/trackrecord/record/ui";
import { matchAllByPubCode, refreshTrackRecordCodes, saveTrackRecordConnection, syncAllTrackRecords } from "@/server/track-record-actions";

export const metadata = { title: "Track Record" };

const COLUMNS = [
  { key: "org", label: "Organization · brand" },
  { key: "publication", label: "Publication" },
  { key: "source", label: "Source" },
  { key: "linked", label: "Linked to" },
  { key: "closed", label: "Closed", right: true },
  { key: "winRate", label: "Win rate", right: true },
  { key: "avg", label: "Avg. return", right: true },
  { key: "sync", label: "Last sync" },
] as const;
type SortKey = (typeof COLUMNS)[number]["key"];
export const dynamic = "force-dynamic";

/** Admin → Track Record: the master view of every organization's publication records, and the shared Airtable. */
export default async function MasterTrackRecord({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string; sort?: string; dir?: string }> }) {
  const query = await searchParams;
  const auth = await readSession();
  const staff = auth.user ? await readStaff(auth.user.id) : null;
  if (!staff || !platformCan(staff.role, PLATFORM_PERMISSIONS.viewOrgs)) return <Denied title="Only platform staff can see the master Track Record" />;
  const canEdit = platformCan(staff.role, PLATFORM_PERMISSIONS.manageModules);
  const db = rawPrisma();
  // Every active publication in every organization (from Publication Setup), with its Track Record settings when it has them.
  // Finance brands only: health and general brands never appear in Track Record.
  const financeBrands = [...(await trackRecordBrandIds())];
  const [connection, services, publications] = await Promise.all([
    loadConnection(),
    db.trackRecordService.findMany({ where: { brandId: { in: financeBrands } } }),
    db.calendarPublication.findMany({ where: { active: true, brandId: { in: financeBrands } }, select: { id: true, code: true, name: true, organizationId: true, brandId: true }, orderBy: [{ organizationId: "asc" }, { brandId: "asc" }, { sortOrder: "asc" }, { name: "asc" }] }),
  ]);
  const [organizations, brands, trades] = await Promise.all([
    db.organization.findMany({ where: { id: { in: [...new Set(publications.map((p) => p.organizationId))] } }, select: { id: true, name: true, slug: true } }),
    db.brand.findMany({ where: { id: { in: [...new Set(publications.map((p) => p.brandId))] } }, select: { id: true, name: true } }),
    db.trackRecordTrade.findMany({ where: { serviceId: { in: services.map((s) => s.id) }, status: "CLOSED" }, select: { serviceId: true, returnPct: true, weight: true } }),
  ]);
  const orgName = new Map(organizations.map((o) => [o.id, o.name]));
  const orgSlug = new Map(organizations.map((o) => [o.id, o.slug]));
  const request = await currentRequest();
  const brandName = new Map(brands.map((b) => [b.id, b.name]));
  const publication = new Map(publications.map((p) => [p.id, p]));
  const serviceOf = new Map(services.map((s) => [s.publicationId, s]));
  const totals = new Map<string, { closed: number; winners: number; sum: number; wSum: number; w: number }>();
  for (const t of trades) {
    if (t.returnPct == null) continue;
    const row = totals.get(t.serviceId) ?? { closed: 0, winners: 0, sum: 0, wSum: 0, w: 0 };
    row.closed++;
    if (t.returnPct > 0) row.winners++;
    row.sum += t.returnPct;
    row.wSum += t.returnPct * t.weight;
    row.w += t.weight;
    totals.set(t.serviceId, row);
  }
  const codes = connectionPubCodes(connection);
  const linksByCode = new Map<string, string[]>();
  for (const s of services) {
    if (s.source !== "AIRTABLE" || !s.airtablePubCode) continue;
    const p = publication.get(s.publicationId);
    linksByCode.set(s.airtablePubCode, [...(linksByCode.get(s.airtablePubCode) ?? []), `${orgName.get(s.organizationId) ?? "?"} · ${p?.code ?? "?"}`]);
  }
  const tracked = services.filter((s) => s.source !== "NONE" && publication.has(s.publicationId));
  const codeSet = new Set(codes.map((c) => c.code));
  const matchable = publications.filter((p) => !serviceOf.get(p.id) && codeSet.has(p.code.toUpperCase())).length;
  const failing = tracked.filter((s) => s.lastSyncOk === false).length;

  // Sortable columns (?sort=&dir=), default organization then publication code.
  const sort = COLUMNS.some((c) => c.key === query.sort) ? (query.sort as SortKey) : "org";
  const dir = query.dir === "desc" ? "desc" : "asc";
  const sortHref = (key: SortKey) => `/track-record?sort=${key}&dir=${sort === key && dir === "asc" ? "desc" : "asc"}`;
  const rows = publications.map((p) => {
    const s = serviceOf.get(p.id) ?? null;
    const source = s?.source ?? "NONE";
    const t = s ? totals.get(s.id) : undefined;
    const avg = t && s ? (s.weighted && t.w > 0 ? t.wSum / t.w : t.sum / t.closed) : null;
    const suggestion = !s && codeSet.has(p.code.toUpperCase());
    return { p, s, source, t, avg, suggestion };
  });
  const value = (r: (typeof rows)[number]): string | number | null => {
    switch (sort) {
      case "org":
        return `${orgName.get(r.p.organizationId) ?? ""} ${brandName.get(r.p.brandId) ?? ""} ${r.p.code}`.toLowerCase();
      case "publication":
        return `${r.p.code} ${r.p.name}`.toLowerCase();
      case "source":
        return r.s ? r.source : "ZZ";
      case "linked":
        return r.s?.airtablePubCode ?? (r.source === "GSHEET" ? "~sheet" : null);
      case "closed":
        return r.t?.closed ?? null;
      case "winRate":
        return r.t ? r.t.winners / r.t.closed : null;
      case "avg":
        return r.avg;
      case "sync":
        return r.s?.lastSyncAt?.getTime() ?? null;
    }
  };
  rows.sort((a, b) => {
    const va = value(a);
    const vb = value(b);
    if (va === vb) return 0;
    if (va === null) return 1; // blanks last either way
    if (vb === null) return -1;
    const cmp = typeof va === "number" && typeof vb === "number" ? va - vb : String(va).localeCompare(String(vb));
    return dir === "asc" ? cmp : -cmp;
  });

  return (
    <div className="space-y-5">
      <PageHeader title="Track Record" description="Every publication of every finance brand (from Publication Setup) and its track record, and the shared Portfolio Tracker Airtable they can be assigned to. Organizations choose each publication's source in Track Record → Settings." />
      <Flash error={query.error} notice={query.notice} />

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {(
          [
            ["Publications", publications.length],
            ["Tracked", tracked.length],
            ["On the shared Airtable", tracked.filter((s) => s.source === "AIRTABLE").length],
            ["On a Google Sheet", tracked.filter((s) => s.source === "GSHEET").length],
            ["Last sync failed", failing],
          ] as const
        ).map(([label, value]) => (
          <div key={label} className="rounded-xl border border-line bg-white px-4 py-3">
            <dt className="text-xs text-muted">{label}</dt>
            <dd className={`text-2xl font-semibold ${label === "Last sync failed" && value ? "text-[#b42318]" : ""}`}>{value}</dd>
          </div>
        ))}
      </dl>

      <section className="rounded-xl border border-line bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <h2 className="text-base font-semibold">All publications</h2>
          <div className="flex flex-wrap gap-2">
            {canEdit && matchable ? (
              <form action={matchAllByPubCode}>
                <button className="inline-flex min-h-10 items-center rounded-lg bg-accent px-3 text-sm font-semibold text-white">Link {matchable} unassigned by pub code</button>
              </form>
            ) : null}
            {canEdit && tracked.length ? (
              <form action={syncAllTrackRecords}>
                <button className="inline-flex min-h-10 items-center rounded-lg border border-line px-3 text-sm font-semibold">Sync all now</button>
              </form>
            ) : null}
          </div>
        </div>
        {publications.length === 0 ? (
          <p className="p-4 text-sm text-muted">No organization has publications in Publication Setup yet.</p>
        ) : (
          <TableScroll>
            <table className="w-full min-w-[980px] text-sm">
              <thead>
                <tr className="bg-canvas text-left text-xs uppercase tracking-wide text-muted">
                  {COLUMNS.map((c) => (
                    <th key={c.key} className={`px-3 py-2 font-semibold first:pl-4 ${"right" in c ? "text-right" : ""}`} aria-sort={sort === c.key ? (dir === "asc" ? "ascending" : "descending") : "none"}>
                      <Link href={sortHref(c.key)} className="inline-flex items-center gap-1 hover:text-ink">
                        {c.label}
                        <span aria-hidden className={sort === c.key ? "text-ink" : "opacity-30"}>
                          {sort === c.key && dir === "desc" ? "▼" : "▲"}
                        </span>
                      </Link>
                    </th>
                  ))}
                  <th className="px-4 py-2">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ p, s, source, t, avg, suggestion }) => {
                  const slug = orgSlug.get(p.organizationId);
                  return (
                    <tr key={p.id} className={`border-t border-line align-top ${suggestion ? "bg-[#fffaeb]" : ""}`}>
                      <td className="px-4 py-3">
                        {orgName.get(p.organizationId) ?? "—"}
                        <span className="block text-xs text-muted">{brandName.get(p.brandId) ?? ""}</span>
                      </td>
                      <td className="px-3 py-3">
                        <strong>{p.code}</strong> · {p.name}
                        {s && source !== "NONE" ? <span className="block text-xs text-muted">{KIND_LABELS[s.kind]}</span> : null}
                      </td>
                      <td className="px-3 py-3">{s ? <SourceBadge source={source} /> : <span className="rounded-md bg-canvas px-2 py-0.5 text-xs font-semibold text-muted">Not set</span>}</td>
                      <td className={`px-3 py-3 ${suggestion ? "text-[#93370d]" : ""}`}>
                        {source === "AIRTABLE" ? `Pub Code ${s?.airtablePubCode ?? "?"}` : source === "GSHEET" ? "Its own sheet" : suggestion ? `Airtable has ${p.code.toUpperCase()}` : "—"}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">{t?.closed ?? (s ? 0 : "—")}</td>
                      <td className="px-3 py-3 text-right tabular-nums">{t ? pct(t.winners / t.closed) : "—"}</td>
                      <td className={`px-3 py-3 text-right font-semibold tabular-nums ${toneClass(avg)}`}>{signedPct(avg)}</td>
                      <td className="px-3 py-3">{s && source !== "NONE" ? <SyncState ok={s.lastSyncOk} at={s.lastSyncAt} message={s.lastSyncMessage} /> : <span className="text-muted">—</span>}</td>
                      <td className="relative whitespace-nowrap px-4 py-3 text-right">
                        <Link href={`/track-record/p/${p.id}`} className="font-semibold text-accent">
                          {canEdit ? (s ? "Edit" : "Set up") : "View"}
                        </Link>
                        {slug && s && source !== "NONE" ? (
                          <a
                            href={buildSiteUrl({ rootDomain: rootDomain(), requestHost: request.host, site: { kind: "org", slug }, pathname: `/performance/open/${p.id}` })}
                            target="_blank"
                            rel="noreferrer"
                            className="ml-3 font-semibold text-accent"
                          >
                            Open ↗
                          </a>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableScroll>
        )}
      </section>

      <section className="rounded-xl border border-line bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <div>
            <h2 className="text-base font-semibold">Pub Codes in the shared Airtable</h2>
            <p className="text-xs text-muted">{connection?.checkedAt ? `Read ${minutesAgo(connection.checkedAt)}${connection.checkMessage ? ` · ${connection.checkMessage}` : ""}` : "Not read yet."}</p>
          </div>
          {canEdit && connection?.airtableBase ? (
            <form action={refreshTrackRecordCodes}>
              <button className="inline-flex min-h-10 items-center rounded-lg border border-line px-3 text-sm font-semibold">Read the Airtable again</button>
            </form>
          ) : null}
        </div>
        {codes.length === 0 ? (
          <p className="p-4 text-sm text-muted">No Pub Codes yet. Connect the Airtable below.</p>
        ) : (
          <TableScroll>
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="bg-canvas text-left text-xs uppercase tracking-wide text-muted">
                  <th className="px-4 py-2 font-semibold">Pub Code</th>
                  <th className="px-3 py-2 font-semibold">Portfolios in Airtable</th>
                  <th className="px-3 py-2 font-semibold">Linked to</th>
                </tr>
              </thead>
              <tbody>
                {codes.map((c) => (
                  <tr key={c.code} className={`border-t border-line ${linksByCode.has(c.code) ? "" : "bg-[#fffaeb]"}`}>
                    <td className="px-4 py-2 font-bold">{c.code}</td>
                    <td className="px-3 py-2">{c.portfolios.join(", ") || "—"}</td>
                    <td className={`px-3 py-2 ${linksByCode.has(c.code) ? "" : "text-[#93370d]"}`}>{linksByCode.get(c.code)?.join("; ") ?? "Not linked to any publication"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        )}
      </section>

      <section className="rounded-xl border border-line bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold">Connection</h2>
          {connection?.checkOk != null ? <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${connection.checkOk ? "bg-[#ecfdf3] text-[#067647]" : "bg-[#fef3f2] text-[#b42318]"}`}>{connection.checkOk ? "Connected" : "Failing"}</span> : null}
        </div>
        {canEdit ? (
          <form action={saveTrackRecordConnection} className="mt-3 space-y-3">
            <label className="block text-sm font-medium">
              Portfolio Tracker base (link or id)
              <input name="base" defaultValue={connection?.airtableBase ?? ""} placeholder="https://airtable.com/app…" className="pc-control mt-1 w-full" />
            </label>
            <div className="grid gap-3 sm:grid-cols-3">
              {(
                [
                  ["portfoliosTable", "Portfolios table", connection?.portfoliosTable, DEFAULT_TABLES.portfolios],
                  ["positionsTable", "Positions table", connection?.positionsTable, DEFAULT_TABLES.positions],
                  ["tradesTable", "Trades table", connection?.tradesTable, DEFAULT_TABLES.trades],
                ] as const
              ).map(([name, label, value, placeholder]) => (
                <label key={name} className="text-sm font-medium">
                  {label}
                  <input name={name} defaultValue={value ?? ""} placeholder={`${placeholder} (name or tbl… id)`} className="pc-control mt-1 w-full" />
                </label>
              ))}
            </div>
            <label className="block text-sm font-medium">
              Airtable personal access token {connection?.airtableTokenEnc ? <span className="font-normal text-muted">(saved; leave empty to keep it)</span> : null}
              <input name="token" type="password" autoComplete="off" className="pc-control mt-1 w-full" />
              <span className="mt-1 block text-xs font-normal text-muted">Read-only scope (data.records:read) on this base is enough. Stored encrypted; never shown again.</span>
            </label>
            <label className="block text-sm font-medium">
              Google service account JSON key (optional, for private sheets) {connection?.googleClientEmail ? <span className="font-normal text-muted">(saved: {connection.googleClientEmail})</span> : null}
              <textarea name="googleKey" rows={3} autoComplete="off" className="pc-control mt-1 w-full font-mono text-xs" />
              <span className="mt-1 block text-xs font-normal text-muted">Enable the Google Sheets API for its project. People share private sheets with its email as Viewer.</span>
            </label>
            {connection?.googleClientEmail ? (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="removeGoogle" className="h-4 w-4" /> Remove the saved service account
              </label>
            ) : null}
            <button className="inline-flex min-h-11 items-center rounded-lg bg-accent px-4 text-sm font-semibold text-white">Save and read the Airtable</button>
          </form>
        ) : (
          <p className="mt-2 text-sm text-muted">{connection?.airtableBase ? `Base ${connection.airtableBase}.` : "Not connected."} Only staff who manage apps can change it.</p>
        )}
      </section>
      <section className="rounded-xl border border-line bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold">Send portfolio changes back to Airtable and Google Sheets</h2>
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${connection?.writeBackEnabled ? "bg-[#ecfdf3] text-[#067647]" : "bg-canvas text-muted"}`}>
            {connection?.writeBackEnabled ? "On" : "Off for every organization"}
          </span>
        </div>
        <p className="mt-2 text-sm text-muted">Positions people change in Live portfolios stay in PubCommand. Sending them back is not built yet.</p>
      </section>
    </div>
  );
}
