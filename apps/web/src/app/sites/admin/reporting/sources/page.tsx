import { platformCan, PLATFORM_PERMISSIONS } from "@pubcommand/core";
import { platformTx } from "@pubcommand/db";
import Link from "next/link";
import { TableScroll } from "@/components/table-scroll";
import { Denied, Flash } from "@/components/ui";
import { readSession, readStaff } from "@/lib/auth";
import { effectiveMapping, nyDate, SALES_FIELDS } from "@/features/reporting/fields";
import { formatUsd } from "@/features/reporting/format";
import { EXPORT_ROW_LIMIT, overlaps, readProgress, type HistoryProgress } from "@/features/reporting/history-tabs";
import { DAILY_SOURCE, HISTORY_SOURCE } from "@/features/reporting/sync";
import { loadConnection } from "@/features/trackrecord/record/connection";
import { LiveSourcesSettings } from "@/features/live-reporting/sources-settings";
import { mailingsStatus } from "@/features/mailings/status";
import { MAILINGS_SOURCE } from "@/features/mailings/sync";
import { captureDailyNow, captureMailingsNow, checkReportHeaders, clearHistoryAction, relinkMailingsAction, saveReportMapping, saveReportSource, startHistory, stopHistory } from "@/server/reporting-actions";

export const dynamic = "force-dynamic";

const card = "mb-4 rounded-xl border border-line bg-white p-4";
const btn = "inline-flex min-h-10 items-center justify-center rounded-lg border border-line bg-white px-3 text-sm font-semibold hover:bg-canvas";
const btnPrimary = "inline-flex min-h-10 items-center justify-center rounded-lg bg-accent px-3 text-sm font-semibold text-white hover:opacity-90";
const label = "flex min-w-0 flex-col gap-1 text-xs font-semibold text-muted";

const TONE: Record<string, string> = {
  OK: "bg-[#d6f5df] text-[#14532d]",
  SAVED: "bg-[#d6f5df] text-[#14532d]",
  RUNNING: "bg-[#dbe6ff] text-[#1e3a8a]",
  FAILED: "bg-[#fef3f2] text-[#912018]",
  IDLE: "bg-[#eef0f3] text-[#3e4a5c]",
  WARN: "bg-[#fff1c2] text-[#6b4700]",
};
function Status({ value, text }: { value: string; text?: string }) {
  return <span className={`inline-flex min-h-6 items-center whitespace-nowrap rounded-full px-2 text-xs font-bold ${TONE[value] ?? TONE.IDLE}`}>{text ?? value.toLowerCase()}</span>;
}

const sheetLink = (id: string) => `https://docs.google.com/spreadsheets/d/${id}/edit`;

const et = (d: Date | null | undefined) => (d ? d.toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) + " ET" : "—");

export default async function ReportingSourcesPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const query = await searchParams;
  const auth = await readSession();
  const staff = auth.user ? await readStaff(auth.user.id) : null;
  if (!staff || !platformCan(staff.role, PLATFORM_PERMISSIONS.manageReporting)) return <Denied />;
  const [sources, captures, connection, saved, mailingsInfo] = await Promise.all([
    platformTx((tx) => tx.reportSource.findMany({ orderBy: { id: "asc" } })),
    platformTx((tx) => tx.salesCapture.findMany({ orderBy: { capturedAt: "desc" }, take: 30, select: { id: true, sourceId: true, capturedAt: true, dates: true, rowCount: true, orders: true, revenueCents: true, status: true, note: true, trigger: true } })),
    loadConnection(),
    platformTx((tx) => tx.$queryRaw<{ last: Date | null }[]>`SELECT MAX(sale_date) AS last FROM sales_records`),
    mailingsStatus(),
  ]);
  const daily = sources.find((s) => s.id === DAILY_SOURCE);
  const history = sources.find((s) => s.id === HISTORY_SOURCE);
  const pubSizes = sources.find((s) => s.id === "pub_sizes");
  const mailings = sources.find((s) => s.id === MAILINGS_SOURCE);
  const now = new Date();
  const lastDay = saved[0]?.last ? saved[0].last.toISOString().slice(0, 10) : null;
  const hourET = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" }).format(now));
  const late = Boolean(daily?.enabled) && hourET >= 11 && (!lastDay || lastDay < nyDate(now, -1));

  return (
    <div className="min-w-0">
      <Flash error={query.error} notice={query.notice} />
      {late ? (
        <p className="mb-4 rounded-md border border-[#fedf89] bg-[#fffaeb] px-3 py-2 text-sm text-[#93370d]">
          Yesterday&apos;s sales have not been saved yet (last saved day: {lastDay ?? "none"}). Check that the daily sheet refreshed and that PubCommand can read it.
        </p>
      ) : null}

      <section className={card}>
        <h2 className="text-base font-semibold">Google access</h2>
        <p className="mt-1 text-sm text-muted">
          {connection?.googleClientEmail ? (
            <>
              Share both sheets as <strong>Viewer</strong> with <strong className="[overflow-wrap:anywhere] text-ink">{connection.googleClientEmail}</strong>. Or set them to &quot;anyone with the link can view&quot;.
            </>
          ) : (
            <>
              No Google service account is saved yet, so PubCommand can only read sheets set to &quot;anyone with the link can view&quot;, and a named tab read that way can come back with blank cells in mixed columns. Add a service account key in{" "}
              <Link href="/track-record" className="font-semibold text-accent">
                Track Record
              </Link>{" "}
              and share both sheets with its email.
            </>
          )}
        </p>
      </section>

      {[daily, history].map((source) => {
        if (!source) return null;
        const isDaily = source.id === DAILY_SOURCE;
        const mapping = effectiveMapping(source.mapping, source.headers);
        return (
          <section key={source.id} className={card}>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold">{source.label}</h2>
              <Status value={source.status} text={source.status === "RUNNING" ? "importing" : undefined} />
              {!source.enabled ? <Status value="WARN" text="off" /> : null}
            </div>
            <p className="mt-1 text-sm text-muted">
              {isDaily
                ? "Wiped each morning, then holds yesterday's sales. PubCommand reads it every hour at :30 (7:30 AM Eastern is the first read after the morning refresh) and saves each day it sees. A day that drops off the sheet stays saved; reading the same day again replaces it."
                : "Every sheet listed, and every tab in each, is imported one after another, 25,000 rows at a time (type a tab name to read only that tab of each sheet). Starting again removes the earlier history import first, so nothing is counted twice. Days the daily sheet saved are skipped. Tabs whose dates overlap, or that stop at exactly 50,000 rows, are flagged."}
            </p>
            <dl className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
              <div className="min-w-0">
                <dt className="text-xs text-muted">Last read</dt>
                <dd>{et(source.lastSyncAt)}</dd>
              </div>
              {source.lastError ? (
                <div className="min-w-0 sm:col-span-2">
                  <dt className="text-xs text-muted">{source.status === "FAILED" ? "Problem" : "Check"}</dt>
                  <dd className={`${source.status === "FAILED" ? "text-[#912018]" : "text-[#93370d]"} [overflow-wrap:anywhere]`}>{source.lastError}</dd>
                </div>
              ) : null}
            </dl>
            {!isDaily ? <HistoryTabs progress={readProgress(source.progress)} running={source.status === "RUNNING"} cursor={source.cursor} /> : null}

            <form action={saveReportSource} className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto] sm:items-end">
              <input type="hidden" name="id" value={source.id} />
              {isDaily ? (
                <label className={label}>
                  Google Sheet link or id
                  <input name="sheet" className="pc-control" defaultValue={source.spreadsheetId ? sheetLink(source.spreadsheetId) : ""} placeholder="https://docs.google.com/spreadsheets/d/…" required />
                </label>
              ) : (
                <label className={label}>
                  Google Sheet links, one per line (e.g. one per year or quarter)
                  <textarea name="sheet" className="pc-control min-h-28 font-mono text-xs" defaultValue={(source.sheets.length ? source.sheets : source.spreadsheetId ? [source.spreadsheetId] : []).map(sheetLink).join("\n")} placeholder="https://docs.google.com/spreadsheets/d/…" required />
                </label>
              )}
              <label className={label}>
                Tab
                <input name="tab" className="pc-control" defaultValue={source.tab} maxLength={100} placeholder={isDaily ? "First tab" : "Every tab"} />
              </label>
              <label className="flex min-h-10 items-center gap-2 text-sm">
                <input type="checkbox" name="enabled" defaultChecked={source.enabled} /> Read automatically
              </label>
              <div className="flex flex-wrap gap-2 sm:col-span-3">
                <button className={btn}>Save sheet</button>
              </div>
            </form>

            <div className="mt-3 flex flex-wrap gap-2 border-t border-line pt-3">
              <form action={checkReportHeaders}>
                <input type="hidden" name="id" value={source.id} />
                <button className={btn}>Read column headers</button>
              </form>
              {isDaily ? (
                <form action={captureDailyNow}>
                  <button className={btnPrimary}>Read now</button>
                </form>
              ) : source.status === "RUNNING" ? (
                <form action={stopHistory}>
                  <button className={btn}>Stop import</button>
                </form>
              ) : (
                <form action={startHistory}>
                  <button className={btnPrimary}>{source.progress || source.cursor > 2 ? "Import again from the top" : "Import history"}</button>
                </form>
              )}
              {!isDaily ? (
                <form action={clearHistoryAction} className="flex flex-wrap items-center gap-2 sm:ml-auto">
                  <label className="flex min-h-10 items-center gap-2 text-sm">
                    <input type="checkbox" name="confirm" /> Remove all history sales
                  </label>
                  <button className="inline-flex min-h-10 items-center justify-center rounded-lg border border-[#fecdca] bg-white px-3 text-sm font-semibold text-[#912018] hover:bg-[#fef3f2]">Clear history</button>
                </form>
              ) : null}
            </div>

            <details className="mt-3" open={source.headers.length > 0 && !source.mapping}>
              <summary className="cursor-pointer text-sm font-semibold">Column mapping {source.headers.length ? `(${source.headers.length} columns in the sheet)` : "(read the headers first)"}</summary>
              {source.headers.length ? (
                <form action={saveReportMapping} className="mt-3">
                  <input type="hidden" name="id" value={source.id} />
                  <p className="mb-2 text-xs text-muted">Matched by header name, so columns can move around in the sheet. Columns that are not mapped are still kept with each row.</p>
                  <div className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
                    {SALES_FIELDS.map((field) => (
                      <label key={field.key} className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] items-center gap-2 text-sm">
                        <span>
                          {field.label}
                          {["creativeCode", "orders", "revenue"].includes(field.key) || (!isDaily && field.key === "saleDate") ? <span className="text-[#912018]"> *</span> : null}
                        </span>
                        <select name={`map_${field.key}`} className="pc-control" defaultValue={mapping[field.key] ?? ""}>
                          <option value="">(not in sheet)</option>
                          {source.headers.filter(Boolean).map((header) => (
                            <option key={header} value={header}>
                              {header}
                            </option>
                          ))}
                        </select>
                      </label>
                    ))}
                  </div>
                  {isDaily ? <p className="mt-2 text-xs text-muted">No sale date column? Each capture is saved as yesterday (Eastern time).</p> : null}
                  <button className={`${btnPrimary} mt-3`}>Save mapping</button>
                </form>
              ) : null}
            </details>
          </section>
        );
      })}

      {pubSizes ? (
        <section className={card}>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold">{pubSizes.label}</h2>
            <Status value={pubSizes.status} />
          </div>
          <p className="mt-1 text-sm text-muted">Today&apos;s list size of every pub code (Item Code, Active Unique Customers). Read once each morning at 7:30 AM Eastern (tried again at 8:30 and 9:30 until the refreshed sheet is saved), so growth builds up day by day. Read now reads it again at any time. Shown on Reporting → Pub Size.</p>
          {pubSizes.lastError ? <p className="mt-2 text-sm text-[#912018]">{pubSizes.lastError}</p> : null}
          <form action={saveReportSource} className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto] sm:items-end">
            <input type="hidden" name="id" value="pub_sizes" />
            <label className={label}>
              Google Sheet link or id
              <input name="sheet" className="pc-control" defaultValue={pubSizes.spreadsheetId ? sheetLink(pubSizes.spreadsheetId) : ""} placeholder="https://docs.google.com/spreadsheets/d/…" required />
            </label>
            <label className={label}>
              Tab
              <input name="tab" className="pc-control" defaultValue={pubSizes.tab} maxLength={100} placeholder="First tab" />
            </label>
            <label className="flex min-h-10 items-center gap-2 text-sm">
              <input type="checkbox" name="enabled" defaultChecked={pubSizes.enabled} /> Read automatically
            </label>
            <div className="sm:col-span-3">
              <button className={btn}>Save sheet</button>
            </div>
          </form>
        </section>
      ) : null}

      {mailings ? (
        <section className={card}>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold">{mailings.label}</h2>
            <Status value={mailings.status} />
          </div>
          <p className="mt-1 text-sm text-muted">
            Agora&apos;s results for every email send (Mailed, opens, clicks and revenue for each offer). Read each morning at 6:15 AM Eastern: each mail date in the sheet replaces what was saved for that day. Each send is then linked to its list in Console → Publications and matched to the iSpy emails that caught it. Shown on Reporting → Mailings and on matched iSpy emails.
          </p>
          {mailings.lastError ? <p className="mt-2 text-sm text-[#912018]">{mailings.lastError}</p> : null}
          <p className="mt-2 text-sm">
            {mailingsInfo.sends.toLocaleString("en-US")} sends saved{mailingsInfo.firstDate ? ` (${mailingsInfo.firstDate} to ${mailingsInfo.lastDate})` : ""} · {mailingsInfo.linked.toLocaleString("en-US")} linked to a list or publication · {mailingsInfo.matched.toLocaleString("en-US")} seen in iSpy
            {mailingsInfo.review ? ` · ${mailingsInfo.review} iSpy matches to review` : ""} · last read {et(mailings.lastSyncAt)}
          </p>
          <form action={saveReportSource} className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto] sm:items-end">
            <input type="hidden" name="id" value={MAILINGS_SOURCE} />
            <label className={label}>
              Google Sheet link or id
              <input name="sheet" className="pc-control" defaultValue={mailings.spreadsheetId ? sheetLink(mailings.spreadsheetId) : ""} placeholder="https://docs.google.com/spreadsheets/d/…" required />
            </label>
            <label className={label}>
              Tab
              <input name="tab" className="pc-control" defaultValue={mailings.tab} maxLength={100} placeholder="First tab" />
            </label>
            <label className="flex min-h-10 items-center gap-2 text-sm">
              <input type="checkbox" name="enabled" defaultChecked={mailings.enabled} /> Read automatically
            </label>
            <div className="sm:col-span-3">
              <button className={btn}>Save sheet</button>
            </div>
          </form>
          <div className="mt-3 flex flex-wrap gap-2">
            <form action={captureMailingsNow}>
              <button className={btnPrimary}>Read now</button>
            </form>
            <form action={relinkMailingsAction}>
              <button className={btn}>Link lists again</button>
            </form>
          </div>
          {mailingsInfo.unlinked.length ? (
            <details className="mt-4">
              <summary className="cursor-pointer text-sm font-semibold">
                Lists not in the registry ({mailingsInfo.unlinked.length})
              </summary>
              <p className="mt-2 text-sm text-muted">
                Add each code to the right list&apos;s synonyms (or set its editorial or dedicated pub code) in{" "}
                <Link href="/publications/manage" className="text-accent underline">
                  Publications → Manage
                </Link>
                , then click Link lists again. A code like SKODED also links when its publication&apos;s pub code is SKO.
              </p>
              <div className="mt-2">
                <TableScroll>
                  <table className="w-full min-w-[36rem] border-collapse text-sm">
                    <thead className="border-b border-line text-left text-xs text-muted">
                      <tr>
                        <th className="px-3 py-2 font-semibold">Code</th>
                        <th className="px-3 py-2 font-semibold">Sheet name</th>
                        <th className="px-3 py-2 font-semibold">Sender</th>
                        <th className="px-3 py-2 text-right font-semibold">Sends</th>
                        <th className="px-3 py-2 font-semibold">Last sent</th>
                      </tr>
                    </thead>
                    <tbody>
                      {mailingsInfo.unlinked.map((u) => (
                        <tr key={u.listCode} className="border-b border-line last:border-b-0">
                          <td className="px-3 py-2 font-semibold">
                            {u.listCode}
                            {u.status === "ambiguous" ? <span className="ml-2"><Status value="WARN" text="more than one match" /></span> : null}
                          </td>
                          <td className="px-3 py-2">{u.elist}</td>
                          <td className="px-3 py-2">{u.sender}</td>
                          <td className="px-3 py-2 text-right">{u.sends}</td>
                          <td className="px-3 py-2">{u.lastDate}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableScroll>
              </div>
            </details>
          ) : null}
        </section>
      ) : null}

      <LiveSourcesSettings />

      <section className={card}>
        <h2 className="text-base font-semibold">Read log</h2>
        <p className="mt-1 text-sm text-muted">Each read that saved rows. Reads that found nothing new are not listed.</p>
        <div className="mt-3">
          <TableScroll>
            <table className="w-full min-w-[40rem] border-collapse text-sm">
              <thead className="border-b border-line text-left text-xs text-muted">
                <tr>
                  <th className="px-3 py-2 font-semibold">Captured</th>
                  <th className="px-3 py-2 font-semibold">Sheet</th>
                  <th className="px-3 py-2 font-semibold">Sale dates</th>
                  <th className="px-3 py-2 text-right font-semibold">Rows</th>
                  <th className="px-3 py-2 text-right font-semibold">Orders</th>
                  <th className="px-3 py-2 text-right font-semibold">Batch revenue</th>
                  <th className="px-3 py-2 font-semibold">Notes</th>
                </tr>
              </thead>
              <tbody>
                {captures.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-3 py-6 text-center text-muted">
                      Nothing captured yet.
                    </td>
                  </tr>
                ) : null}
                {captures.map((c) => (
                  <tr key={c.id} className="border-b border-line last:border-0">
                    <td className="whitespace-nowrap px-3 py-2">{et(c.capturedAt)}</td>
                    <td className="px-3 py-2">{c.sourceId === DAILY_SOURCE ? "Daily" : "History"}{c.trigger === "manual" ? " (manual)" : ""}</td>
                    <td className="px-3 py-2">{c.dates.length > 2 ? `${c.dates[0]} – ${c.dates[c.dates.length - 1]}` : c.dates.join(c.sourceId === HISTORY_SOURCE ? " – " : ", ") || "—"}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{c.rowCount.toLocaleString("en-US")}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{c.orders.toLocaleString("en-US")}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatUsd(Number(c.revenueCents))}</td>
                    <td className="px-3 py-2 text-xs text-muted">{c.note ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        </div>
      </section>
    </div>
  );
}

/** The history spreadsheet's tabs: what each one held, which is being read, and what looks wrong. */
function HistoryTabs({ progress, running, cursor }: { progress: HistoryProgress | null; running: boolean; cursor: number }) {
  if (!progress?.tabs.length) return <p className="mt-3 text-sm text-muted">Not imported yet. Every sheet listed, and every tab in each, is read one after another.</p>;
  const shared = overlaps(progress.tabs);
  const day = (d: string | null) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "—");
  return (
    <div className="mt-3">
      <TableScroll>
        <table className="w-full min-w-[34rem] border-collapse text-sm">
          <thead className="border-b border-line text-left text-xs text-muted">
            <tr>
              <th className="px-3 py-2 font-semibold">Sheet / tab</th>
              <th className="px-3 py-2 font-semibold">Dates</th>
              <th className="px-3 py-2 text-right font-semibold">Rows</th>
              <th className="px-3 py-2 font-semibold">State</th>
            </tr>
          </thead>
          <tbody>
            {progress.tabs.map((t, i) => {
              const now = running && i === progress.index;
              const cut = t.done && t.sheetRows === EXPORT_ROW_LIMIT;
              const shares = shared.filter((o) => o.a === t.label || o.b === t.label);
              return (
                <tr key={`${t.sheetId}-${t.gid ?? ""}-${t.name}`} className="border-b border-line last:border-0">
                  <td className="px-3 py-2 font-medium [overflow-wrap:anywhere]">{t.label || t.name || "First tab"}</td>
                  <td className="whitespace-nowrap px-3 py-2">{t.first ? `${day(t.first)} – ${day(t.last)}` : "—"}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{t.saved.toLocaleString("en-US")}</td>
                  <td className="px-3 py-2">
                    {now ? <Status value="RUNNING" text={`reading row ${cursor.toLocaleString("en-US")}`} /> : t.done ? <Status value="OK" text="done" /> : <Status value="IDLE" text={running ? "waiting" : "not read"} />}
                    {cut ? <span className="ml-1"><Status value="WARN" text="cut off at 50,000?" /></span> : null}
                    {shares.length ? <span className="ml-1"><Status value="WARN" text={`dates overlap ${shares.map((o) => `"${o.a === t.label ? o.b : o.a}"`).join(", ")}`} /></span> : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableScroll>
    </div>
  );
}
