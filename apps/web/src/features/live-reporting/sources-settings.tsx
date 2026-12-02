import { platformTx } from "@pubcommand/db";
import Link from "next/link";
import { saveLiveSource } from "@/server/live-reporting-actions";
import { KEEN_FIELD_DEFAULTS, keenFields, type KeenFields } from "./keen";
import { loadSources, sourceName } from "./sources";
import { SOURCE_KINDS } from "./types";

/** Console → Reporting → Sources → Joe's Live Boards: how each group's live orders are read, its key, and its lock. */

const card = "mb-4 rounded-xl border border-line bg-white p-4";
const btn = "inline-flex min-h-10 items-center justify-center rounded-lg border border-line bg-white px-3 text-sm font-semibold hover:bg-canvas";
const btnPrimary = "inline-flex min-h-10 items-center justify-center rounded-lg bg-accent px-3 text-sm font-semibold text-white hover:opacity-90";
const label = "flex min-w-0 flex-col gap-1 text-xs font-semibold text-muted";
const input = "min-h-10 w-full rounded-lg border border-line bg-white px-3 text-sm font-normal text-ink";

const KEEN_LABELS: Record<keyof KeenFields, string> = {
  collection: "Keen collection name",
  revenue: "Revenue",
  publication: "Publication",
  offer: "Offer",
  code: "Promo code",
  campaign: "Campaign",
  url: "Promo link (URL)",
  source: "Source",
  method: "Method",
};

const et = (d: Date | null) => (d ? d.toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " ET" : "never");

function setting(settings: unknown, key: string): string {
  const v = settings && typeof settings === "object" ? (settings as Record<string, unknown>)[key] : undefined;
  return typeof v === "string" ? v : "";
}

export async function LiveSourcesSettings() {
  const [sources, orgs, publishers] = await Promise.all([
    loadSources(),
    platformTx((tx) => tx.organization.findMany({ where: { deletedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true } })),
    platformTx((tx) => tx.ispyPublisher.findMany({ where: { feed: "FINPUB" }, orderBy: { name: "asc" }, select: { id: true, name: true } })),
  ]);
  return (
    <section className={card} id="live-boards">
      <h2 className="text-base font-semibold">Joe&apos;s Live Boards</h2>
      <p className="mt-1 text-sm text-muted">
        Where each group&apos;s live orders come from (
        <Link href="/reporting/live" className="font-semibold text-accent">
          open the boards
        </Link>
        ). Keys and tokens are encrypted and never shown again; leave the key box empty to keep the saved one. Everyone with Reporting sees every board. <strong className="text-ink">Lock</strong> a board to show only its top-line numbers to people outside its organization.
      </p>
      <div className="mt-3 space-y-3">
        {sources.map((s) => {
          const keen = keenFields(s.settings);
          return (
            <details key={s.id} className="rounded-lg border border-line" open={s.status === "FAILED"}>
              <summary className="flex min-h-11 cursor-pointer flex-wrap items-center gap-2 px-3 py-2 text-sm">
                <strong>{sourceName(s)}</strong>
                <span className="text-muted">· {SOURCE_KINDS.find((k) => k.value === s.kind)?.label ?? s.kind}</span>
                {s.locked ? <span className="rounded-full bg-[#fff1c2] px-2 text-xs font-bold text-[#6b4700]">Locked</span> : null}
                {!s.enabled ? <span className="rounded-full bg-[#eef0f3] px-2 text-xs font-bold text-[#3e4a5c]">Hidden</span> : null}
                <span className={`rounded-full px-2 text-xs font-bold ${s.status === "OK" ? "bg-[#d6f5df] text-[#14532d]" : s.status === "FAILED" ? "bg-[#fef3f2] text-[#912018]" : "bg-[#eef0f3] text-[#3e4a5c]"}`}>
                  {s.status === "OK" ? `Working · ${et(s.lastOkAt)}` : s.status === "FAILED" ? "Not working" : "Not tested yet"}
                </span>
              </summary>
              <div className="border-t border-line p-3">
                {s.lastError ? <p className="mb-3 rounded-md bg-[#fef3f2] px-3 py-2 text-sm text-[#912018]">{s.lastError}</p> : null}
                <form action={saveLiveSource} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <input type="hidden" name="id" value={s.id} />
                  <label className={label}>
                    How orders are read
                    <select name="kind" defaultValue={s.kind} className={input}>
                      {SOURCE_KINDS.map((k) => (
                        <option key={k.value} value={k.value}>
                          {k.label}
                        </option>
                      ))}
                    </select>
                    <span className="font-normal">{SOURCE_KINDS.find((k) => k.value === s.kind)?.hint}</span>
                  </label>
                  <label className={label}>
                    Card label
                    <input name="feedLabel" defaultValue={s.feedLabel} className={input} placeholder="Orders" />
                  </label>
                  <label className={`${label} sm:col-span-2`}>
                    Feed address (URL) or Keen project ID
                    <input name="endpoint" defaultValue={s.endpoint} className={input} placeholder="https://… or Keen project ID" autoComplete="off" />
                  </label>
                  <label className={label}>
                    Access key {s.secretHint ? <span className="font-normal">(saved: {s.secretHint})</span> : null}
                    <input name="secret" type="password" className={input} placeholder={s.secretHint ? "Leave empty to keep" : "Paste the key"} autoComplete="new-password" />
                  </label>
                  <label className={label}>
                    Publisher (from Publications)
                    <select name="publisherId" defaultValue={s.publisherId ?? ""} className={input}>
                      <option value="">Not linked (shows &quot;{s.name}&quot;)</option>
                      {publishers.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className={label}>
                    Organization (can open it when locked)
                    <select name="linkedOrganizationId" defaultValue={s.linkedOrganizationId ?? ""} className={input}>
                      <option value="">Not linked</option>
                      {orgs.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="flex flex-wrap items-center gap-4 text-sm sm:col-span-2">
                    <label className="inline-flex min-h-10 items-center gap-2">
                      <input type="checkbox" name="enabled" defaultChecked={s.enabled} /> Show this board
                    </label>
                    <label className="inline-flex min-h-10 items-center gap-2">
                      <input type="checkbox" name="locked" defaultChecked={s.locked} /> Lock board
                    </label>
                    {s.secretHint ? (
                      <label className="inline-flex min-h-10 items-center gap-2">
                        <input type="checkbox" name="clearSecret" /> Remove the saved key
                      </label>
                    ) : null}
                  </div>
                  <details className="rounded-lg border border-line p-3 sm:col-span-2">
                    <summary className="flex min-h-10 cursor-pointer items-center text-sm font-semibold">Advanced</summary>
                    <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <label className={label}>
                        Key header name (optional)
                        <input name="authHeader" defaultValue={setting(s.settings, "authHeader")} className={input} placeholder="Authorization" />
                      </label>
                      <label className={label}>
                        Group name in a totals feed (optional)
                        <input name="groupKey" defaultValue={setting(s.settings, "groupKey")} className={input} placeholder={s.id} />
                      </label>
                    </div>
                    <p className="mt-3 text-xs font-semibold text-muted">Keen field names (Keen only; empty boxes use the names shown)</p>
                    <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-3">
                      {(Object.keys(KEEN_FIELD_DEFAULTS) as (keyof KeenFields)[]).map((key) => (
                        <label key={key} className={label}>
                          {KEEN_LABELS[key]}
                          <input name={`keen_${key}`} defaultValue={keen[key] === KEEN_FIELD_DEFAULTS[key] ? "" : keen[key]} placeholder={KEEN_FIELD_DEFAULTS[key]} className={input} />
                        </label>
                      ))}
                    </div>
                  </details>
                  <div className="flex flex-wrap gap-2 sm:col-span-2">
                    <button type="submit" name="then" value="test" className={btnPrimary}>
                      Save and test
                    </button>
                    <button type="submit" className={btn}>
                      Save only
                    </button>
                  </div>
                </form>
              </div>
            </details>
          );
        })}
      </div>
    </section>
  );
}
