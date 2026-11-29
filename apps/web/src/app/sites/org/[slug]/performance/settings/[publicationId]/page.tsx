import Link from "next/link";
import { notFound } from "next/navigation";
import { Denied, Flash } from "@/components/ui";
import { TableScroll } from "@/components/table-scroll";
import { trackAccess } from "@/features/trackrecord/context";
import { loadSheetTabs, saveServiceSettings, syncServiceNow } from "@/features/trackrecord/record/actions";
import { connectionPubCodes, loadConnection } from "@/features/trackrecord/record/connection";
import { brandServices } from "@/features/trackrecord/record/data";
import { portfolioChoices, serviceTabs, stringMap } from "@/features/trackrecord/record/sync";
import { SyncState } from "@/features/trackrecord/record/ui";
import { FIELD_LABELS, SHEET_FIELDS } from "../../../../../../../../../../modules/performance/record-sheet";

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
  const source = service?.source ?? (codes.some((c) => c.code === publication.code.toUpperCase()) ? "AIRTABLE" : "NONE");
  const selectedCode = service?.airtablePubCode ?? (codes.some((c) => c.code === publication.code.toUpperCase()) ? publication.code.toUpperCase() : "");
  // Which publication already uses each Airtable code, so a code is not given to two publications by mistake.
  const usedBy = new Map(entries.filter((e) => e.service?.source === "AIRTABLE" && e.service.airtablePubCode && e.publication.id !== publication.id).map((e) => [e.service!.airtablePubCode!, e.publication]));
  const portfolios = codes.find((c) => c.code === selectedCode)?.portfolios ?? [];
  const choices = portfolioChoices(service?.airtablePortfolios);
  const tabs = service ? serviceTabs(service) : [];
  const tabRows = [...tabs, { tab: "", portfolio: "", inHeadline: true }, { tab: "", portfolio: "", inHeadline: true }];
  const columns = stringMap(service?.columnMap);
  const aliases = Object.entries(stringMap(service?.editorAliases))
    .map(([k, v]) => `${k} = ${v}`)
    .join("\n");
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

      <form action={saveServiceSettings} className="space-y-4">
        <input type="hidden" name="publicationId" value={publication.id} />
        <section className={card}>
          <h3 className="font-semibold">Where do its trades come from?</h3>
          <div className="grid gap-2 sm:grid-cols-3">
            {(
              [
                ["AIRTABLE", "Airtable", "The shared Portfolio Tracker"],
                ["GSHEET", "Google Sheet", "The publication's own sheet"],
                ["NONE", "Not tracked", "Hidden from Track Record"],
              ] as const
            ).map(([value, label, hint]) => (
              <label key={value} className="flex min-h-11 gap-2 rounded-lg border border-line p-3 has-[:checked]:border-accent has-[:checked]:bg-[#f3f6fe]">
                <input type="radio" name="source" value={value} defaultChecked={source === value} className="mt-1 accent-[#1d4ed8]" />
                <span>
                  <strong className="block">{label}</strong>
                  <span className="text-sm text-muted">{hint}</span>
                </span>
              </label>
            ))}
          </div>
        </section>

        <section className={card}>
          <h3 className="font-semibold">If Airtable</h3>
          {codes.length === 0 ? (
            <p className="text-sm text-muted">The shared Airtable is not connected yet, or has not been read. PubCommand staff set it up in the admin console → Track Record.</p>
          ) : (
            <>
              <label className="block text-sm font-medium">
                Airtable publication (Pub Code)
                <select name="airtablePubCode" defaultValue={selectedCode} className="pc-control mt-1 w-full">
                  <option value="">Pick one…</option>
                  {codes.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code} · {c.portfolios.slice(0, 3).join(", ")}
                      {c.portfolios.length > 3 ? ` +${c.portfolios.length - 3}` : ""}
                      {c.code === publication.code.toUpperCase() ? " · same pub code" : ""}
                      {usedBy.has(c.code) ? ` · used by ${usedBy.get(c.code)!.code}` : ""}
                    </option>
                  ))}
                </select>
              </label>
              <p className="text-xs text-muted">The Airtable code does not have to match ours (in the Portfolio Tracker, &quot;MTA&quot; is The War Room). This link is the translation.</p>
              {portfolios.length ? (
                <div className="space-y-2">
                  <p className="text-sm font-medium">Portfolios in Airtable for {selectedCode}</p>
                  <div className="divide-y divide-line rounded-lg border border-line">
                    {portfolios.map((name, i) => (
                      <div key={name} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
                        <input type="hidden" name={`pf_name_${i}`} value={name} />
                        <label className="flex min-h-10 min-w-0 flex-1 items-center gap-2">
                          <input type="checkbox" name={`pf_include_${i}`} defaultChecked={choices[name]?.include ?? true} className="h-4 w-4 accent-[#1d4ed8]" />
                          <span className="[overflow-wrap:anywhere]">{name}</span>
                        </label>
                        <input name={`pf_label_${i}`} defaultValue={choices[name]?.label ?? ""} placeholder="Show as (blank = same name)" aria-label={`Show ${name} as`} className="pc-control w-full sm:w-64" />
                      </div>
                    ))}
                  </div>
                  <p className="text-xs text-muted">Untick a portfolio to leave it out. Give two portfolios the same &quot;show as&quot; name to merge them.</p>
                </div>
              ) : selectedCode ? (
                <p className="text-sm text-muted">Save to see this code&apos;s portfolios.</p>
              ) : null}
            </>
          )}
        </section>

        <section className={card}>
          <h3 className="font-semibold">If Google Sheet</h3>
          <label className="block text-sm font-medium">
            Sheet link
            <input name="sheet" defaultValue={service?.sheetId ? `https://docs.google.com/spreadsheets/d/${service.sheetId}/edit` : ""} placeholder="https://docs.google.com/spreadsheets/d/…" className="pc-control mt-1 w-full" />
          </label>
          <p className="text-xs text-muted">
            {connection?.googleClientEmail ? (
              <>
                Private sheets: share them as Viewer with <strong className="[overflow-wrap:anywhere]">{connection.googleClientEmail}</strong>. Otherwise set the sheet to &quot;anyone with the link can view&quot;.
              </>
            ) : (
              <>Set the sheet to &quot;anyone with the link can view&quot;.</>
            )}
          </p>
          <div className="space-y-2">
            <p className="text-sm font-medium">Tabs → portfolios</p>
            <TableScroll>
              <table className="w-full min-w-[560px] text-sm">
                <thead>
                  <tr className="bg-canvas text-left text-xs text-muted">
                    <th className="px-3 py-2 font-medium">Tab in the sheet</th>
                    <th className="px-3 py-2 font-medium">Portfolio name</th>
                    <th className="px-3 py-2 font-medium">In headline numbers</th>
                  </tr>
                </thead>
                <tbody>
                  {tabRows.map((t, i) => (
                    <tr key={i} className="border-t border-line">
                      <td className="px-3 py-2">
                        <input name={`tab_${i}`} defaultValue={t.tab} placeholder={i === tabs.length ? "Add a tab, e.g. Since Inception" : ""} aria-label="Tab name" className="pc-control w-full" />
                      </td>
                      <td className="px-3 py-2">
                        <input name={`tabPortfolio_${i}`} defaultValue={t.tab ? t.portfolio : ""} aria-label="Portfolio name" className="pc-control w-full" />
                      </td>
                      <td className="px-3 py-2">
                        <input type="checkbox" name={`tabHeadline_${i}`} defaultChecked={t.inHeadline} aria-label="In headline numbers" className="h-4 w-4 accent-[#1d4ed8]" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
            <p className="text-xs text-muted">Each tab needs a header row with at least Symbol and Open date. A Portfolio column in the sheet wins over the tab&apos;s portfolio name. A tab out of the headline gets its own table on the publication page.</p>
          </div>
          <details className="rounded-lg border border-line p-3">
            <summary className="cursor-pointer text-sm font-medium">Column names (only if the sheet uses unusual headers)</summary>
            <p className="mt-2 text-xs text-muted">Columns are found by their usual names (Symbol/Ticker, Open Date/Entry Date, Return %/Gain %…). Type a header here to use it instead.</p>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {SHEET_FIELDS.map((field) => (
                <label key={field} className="text-xs text-muted">
                  {FIELD_LABELS[field]}
                  <input name={`col_${field}`} defaultValue={columns[field] ?? ""} className="pc-control mt-1 w-full" />
                </label>
              ))}
            </div>
          </details>
        </section>

        <section className={card}>
          <h3 className="font-semibold">How its record is shown</h3>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-sm font-medium">
              Type
              <select name="kind" defaultValue={service?.kind ?? "TRADING"} className="pc-control mt-1 w-full">
                <option value="TRADING">Trading</option>
                <option value="HYBRID">Trading &amp; investing</option>
                <option value="INVESTING">Long-term</option>
              </select>
            </label>
            <label className="text-sm font-medium">
              Compare with
              <select name="benchmark" defaultValue={service?.benchmark ?? "SPY"} className="pc-control mt-1 w-full">
                <option value="SPY">S&amp;P 500</option>
                <option value="QQQ">Nasdaq 100</option>
                <option value="IWM">Russell 2000</option>
                <option value="DIA">Dow 30</option>
                <option value="MDY">S&amp;P MidCap 400</option>
              </select>
            </label>
          </div>
          <div className="space-y-2 text-sm">
            <label className="flex min-h-10 items-center gap-2">
              <input type="checkbox" name="weighted" defaultChecked={service?.weighted ?? false} className="h-4 w-4 accent-[#1d4ed8]" /> Weighted average return (each trade by its weight)
            </label>
            <label className="flex min-h-10 items-center gap-2">
              <input type="checkbox" name="byEditor" defaultChecked={service?.byEditor ?? false} className="h-4 w-4 accent-[#1d4ed8]" /> Show each editor&apos;s numbers separately
            </label>
            <label className="flex min-h-10 items-center gap-2">
              <input type="checkbox" name="premiumCapture" defaultChecked={service?.premiumCapture ?? false} className="h-4 w-4 accent-[#1d4ed8]" /> Show premium captured on put sells
            </label>
          </div>
          <label className="block text-sm font-medium">
            Editor shorthand (one per line)
            <textarea name="editorAliases" defaultValue={aliases} rows={3} placeholder={"B = Bryan Bottarelli\nK = Karim Rahemtulla"} className="pc-control mt-1 w-full" />
          </label>
        </section>

        <div className="flex flex-wrap justify-end gap-2">
          <Link href="/performance/settings" className="inline-flex min-h-11 items-center rounded-lg border border-line bg-white px-4 text-sm font-semibold">
            Cancel
          </Link>
          <button className="inline-flex min-h-11 items-center rounded-lg bg-accent px-4 text-sm font-semibold text-white">Save and sync</button>
        </div>
      </form>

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
