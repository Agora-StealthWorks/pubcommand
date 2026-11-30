import Link from "next/link";
import { TableScroll } from "@/components/table-scroll";
import { FIELD_LABELS, SHEET_FIELDS } from "../../../../../../modules/performance/record-sheet";
import type { PubCode } from "./connection";
import { detectedTabs, portfolioChoices, serviceTabs, stringMap, type ServiceRow } from "./sync";

const card = "space-y-3 rounded-xl border border-line bg-white p-4 sm:p-5";

/**
 * One publication's Track Record settings form: source (shared Airtable, Google Sheet, not tracked) and how its
 * record is shown. Used by the organization's Track Record → Settings and by the admin console.
 */
export function ServiceSettingsForm({
  action,
  publication,
  service,
  codes,
  usedBy,
  googleClientEmail,
  cancelHref,
}: {
  action: (formData: FormData) => Promise<void>;
  publication: { id: string; code: string };
  service: ServiceRow | null;
  codes: PubCode[];
  /** Airtable code → the other publication of the same organization already using it. */
  usedBy: Map<string, { code: string }>;
  googleClientEmail: string | null;
  cancelHref: string;
}) {
  const source = service?.source ?? (codes.some((c) => c.code === publication.code.toUpperCase()) ? "AIRTABLE" : "NONE");
  const selectedCode = service?.airtablePubCode ?? (codes.some((c) => c.code === publication.code.toUpperCase()) ? publication.code.toUpperCase() : "");
  const portfolios = codes.find((c) => c.code === selectedCode)?.portfolios ?? [];
  const choices = portfolioChoices(service?.airtablePortfolios);
  const tabs = service ? serviceTabs(service) : [];
  const found = service ? detectedTabs(service) : [];
  const columns = stringMap(service?.columnMap);
  const aliases = Object.entries(stringMap(service?.editorAliases))
    .map(([k, v]) => `${k} = ${v}`)
    .join("\n");
  return (
      <form action={action} className="space-y-4">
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
            {googleClientEmail ? (
              <>
                Private sheets: share them as Viewer with <strong className="[overflow-wrap:anywhere]">{googleClientEmail}</strong>. Otherwise set the sheet to &quot;anyone with the link can view&quot;.
              </>
            ) : (
              <>Set the sheet to &quot;anyone with the link can view&quot;.</>
            )}
          </p>
          <p className="rounded-lg bg-canvas px-3 py-2 text-sm">
            Just paste the link. Every tab with a trade list (a header row with Symbol and Open date) is read automatically; summary and note tabs are
            skipped, and a trade that appears on more than one tab (the whole record and a month or year tab) is counted once.
          </p>
          {found.length ? (
            <details className="rounded-lg border border-line p-3" open={found.some((t) => !t.read)}>
              <summary className="cursor-pointer text-sm font-medium">
                Tabs found on the last sync · {found.filter((t) => t.read).length} read, {found.filter((t) => !t.read).length} skipped
              </summary>
              <TableScroll>
                <table className="mt-2 w-full min-w-[640px] text-sm">
                  <thead>
                    <tr className="bg-canvas text-left text-xs text-muted">
                      <th className="px-3 py-2 font-medium">Read</th>
                      <th className="px-3 py-2 font-medium">Tab</th>
                      <th className="px-3 py-2 text-right font-medium">Trades</th>
                      <th className="px-3 py-2 font-medium">Portfolio name</th>
                      <th className="px-3 py-2 font-medium">In headline</th>
                    </tr>
                  </thead>
                  <tbody>
                    {found.map((t, i) => {
                      const choice = tabs.find((x) => x.tab === t.tab);
                      return (
                        <tr key={t.tab} className="border-t border-line align-top">
                          <td className="px-3 py-2">
                            <input type="hidden" name={`tab_${i}`} value={t.tab} />
                            <input type="checkbox" name={`tabInclude_${i}`} defaultChecked={choice ? choice.include : true} aria-label={`Read ${t.tab}`} className="h-4 w-4 accent-[#1d4ed8]" />
                          </td>
                          <td className="px-3 py-2">
                            <span className="font-medium [overflow-wrap:anywhere]">{t.tab}</span>
                            {t.note ? <span className="block text-xs text-muted">{t.note}</span> : null}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">{t.read ? t.trades : "—"}</td>
                          <td className="px-3 py-2">
                            <input name={`tabPortfolio_${i}`} defaultValue={choice?.portfolio ?? ""} placeholder={t.portfolio} aria-label={`Portfolio name for ${t.tab}`} className="pc-control w-full" />
                          </td>
                          <td className="px-3 py-2">
                            <input type="checkbox" name={`tabHeadline_${i}`} defaultChecked={choice ? choice.inHeadline : t.inHeadline} aria-label={`${t.tab} in headline numbers`} className="h-4 w-4 accent-[#1d4ed8]" />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </TableScroll>
              <p className="mt-2 text-xs text-muted">Nothing here needs changing. Untick a tab to leave it out, rename its portfolio, or keep it out of the headline numbers (it then gets its own table). New tabs added to the sheet later are read automatically.</p>
            </details>
          ) : null}
          <details className="rounded-lg border border-line p-3">
            <summary className="cursor-pointer text-sm font-medium">Column names (only if a tab is skipped because its headers are unusual)</summary>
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
          <Link href={cancelHref} className="inline-flex min-h-11 items-center rounded-lg border border-line bg-white px-4 text-sm font-semibold">
            Cancel
          </Link>
          <button className="inline-flex min-h-11 items-center rounded-lg bg-accent px-4 text-sm font-semibold text-white">Save and sync</button>
        </div>
      </form>
  );
}
