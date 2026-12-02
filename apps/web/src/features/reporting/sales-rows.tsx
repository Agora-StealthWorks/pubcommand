"use client";

import Link from "next/link";
import { Fragment, useState } from "react";
import { reportingBreakdown } from "@/server/reporting-actions";
import { aovCents, formatUsd } from "./format";
import type { CodePromoLink } from "./promo-links";
import type { BreakdownRow, Group, SalesGroupRow } from "./queries";

/** The small "in Promo Analyzer" mark next to a creative code: opens its promo record. */
function PromoMark({ link }: { link: CodePromoLink }) {
  const label = `In Promo Analyzer — open promo: ${link.title}`;
  return (
    <Link
      href={`/promo-studio/${link.promoId}`}
      aria-label={label}
      title={label}
      onClick={(e) => e.stopPropagation()}
      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#dcfae6] text-[11px] text-[#067647] hover:bg-[#abefc6]"
    >
      <span aria-hidden>◆</span>
    </Link>
  );
}

const td = "px-3 py-2.5 align-top";
const num = "px-3 py-2.5 text-right tabular-nums whitespace-nowrap";

/** "2026-11-03" → "Nov 3, 2026"; "—" when there is none. */
/** The mail month: "2021-12-01" → "Dec 2021"; "—" when there is none. */
function mailDay(day: string | null): string {
  return day ? new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" }) : "—";
}

function Aov({ revenueCents, orders }: { revenueCents: number; orders: number }) {
  const aov = aovCents(revenueCents, orders);
  return <>{aov == null ? "—" : formatUsd(aov)}</>;
}

/** Only http(s) links are clickable. */
function safeLink(url: string): string | null {
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function Breakdown({ rows, group }: { rows: BreakdownRow[]; group: Group }) {
  const creative = group === "creative";
  const total = rows.reduce((t, r) => ({ orders: t.orders + r.orders, revenueCents: t.revenueCents + r.revenueCents }), { orders: 0, revenueCents: 0 });
  if (!rows.length) return <p className="text-sm text-muted">No rows.</p>;
  return (
    <>
      <div className="pc-scroll relative rounded-lg border border-line bg-white">
        <table className="w-full min-w-[32rem] border-collapse text-[13px]">
          <thead>
            <tr className="border-b border-line text-left text-xs text-muted">
              {creative ? (
                <>
                  <th className="px-3 py-2 font-semibold">IRIS Page 1</th>
                  <th className="px-3 py-2 font-semibold">Vendor</th>
                  <th className="px-3 py-2 font-semibold">IRIS link</th>
                </>
              ) : (
                <th className="px-3 py-2 font-semibold">{group === "affiliate" ? "Pub" : "Creative code"}</th>
              )}
              <th className="px-3 py-2 text-right font-semibold">Orders</th>
              <th className="px-3 py-2 text-right font-semibold">Batch revenue</th>
              <th className="px-3 py-2 text-right font-semibold">AOV</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const link = safeLink(r.irisLink);
              return (
                <tr key={i} className="border-b border-line last:border-0">
                  {creative ? (
                    <>
                      <td className="px-3 py-2">{r.irisPage1 || "—"}</td>
                      <td className="px-3 py-2">{r.vendor || "—"}</td>
                      <td className="max-w-[18rem] px-3 py-2 [overflow-wrap:anywhere]">
                        {link ? (
                          <a href={link} target="_blank" rel="noopener noreferrer" className="font-medium text-accent hover:underline">
                            {r.irisLink.replace(/^https?:\/\//, "")} ↗
                          </a>
                        ) : (
                          r.irisLink || "—"
                        )}
                      </td>
                    </>
                  ) : (
                    <td className="px-3 py-2 font-semibold">{r.label || "(blank)"}</td>
                  )}
                  <td className="px-3 py-2 text-right tabular-nums">{r.orders.toLocaleString("en-US")}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatUsd(r.revenueCents)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    <Aov revenueCents={r.revenueCents} orders={r.orders} />
                  </td>
                </tr>
              );
            })}
          </tbody>
          {rows.length > 1 ? (
            <tfoot>
              <tr className="border-t border-line font-semibold">
                <td className="px-3 py-2" colSpan={creative ? 3 : 1}>
                  Total
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{total.orders.toLocaleString("en-US")}</td>
                <td className="px-3 py-2 text-right tabular-nums">{formatUsd(total.revenueCents)}</td>
                <td className="px-3 py-2 text-right tabular-nums">
                  <Aov {...total} />
                </td>
              </tr>
            </tfoot>
          ) : null}
        </table>
      </div>
    </>
  );
}

/** The report's rows. A click opens the breakdown, loaded once per row. */
export function SalesRows({
  rows,
  group,
  query,
  promoLinks = {},
  breakdown = reportingBreakdown,
}: {
  rows: SalesGroupRow[];
  group: Group;
  query: string;
  promoLinks?: Record<string, CodePromoLink>;
  /** Loads an expanded row: the console's action, or the Reporting app's (its own rows only). */
  breakdown?: (query: string, group: Group, key: string) => Promise<BreakdownRow[]>;
}) {
  const [open, setOpen] = useState<Record<string, BreakdownRow[] | "loading" | "error">>({});
  const creative = group === "creative";
  const columns = creative ? 6 : 4;

  async function toggle(key: string) {
    if (open[key]) {
      setOpen(({ [key]: _closed, ...rest }) => rest);
      return;
    }
    setOpen((o) => ({ ...o, [key]: "loading" }));
    try {
      const detail = await breakdown(query, group, key);
      setOpen((o) => (o[key] ? { ...o, [key]: detail } : o));
    } catch {
      setOpen((o) => (o[key] ? { ...o, [key]: "error" } : o));
    }
  }

  if (!rows.length) {
    return (
      <tbody>
        <tr>
          <td colSpan={columns} className="px-3 py-10 text-center text-sm text-muted">
            No sales match these filters.
          </td>
        </tr>
      </tbody>
    );
  }
  return (
    <tbody>
      {rows.map((row) => {
        const state = open[row.key];
        return (
          <Fragment key={row.key}>
            <tr className="cursor-pointer border-b border-line hover:bg-canvas" onClick={() => toggle(row.key)}>
              {creative ? (
                <td className={`${td} whitespace-nowrap font-semibold`}>
                  <button type="button" aria-expanded={Boolean(state)} className="inline-flex items-center gap-1.5 text-left" onClick={(e) => (e.stopPropagation(), toggle(row.key))}>
                    <span aria-hidden className={`inline-block w-3 text-muted transition-transform ${state ? "rotate-90" : ""}`}>▸</span>
                    {row.key || "(blank)"}
                  </button>
                  {promoLinks[row.key] ? (
                    <span className="ml-1.5 inline-flex align-middle">
                      <PromoMark link={promoLinks[row.key]!} />
                    </span>
                  ) : null}
                </td>
              ) : null}
              {creative ? <td className={`${td} whitespace-nowrap tabular-nums`}>{mailDay(row.mailDate)}</td> : null}
              <td className={td}>
                {creative ? (
                  <span className="flex min-w-0 items-baseline gap-1">
                    <span className="block max-w-[11rem] truncate sm:max-w-none sm:whitespace-normal" title={row.pub}>
                      {row.pub}
                    </span>
                    {row.pubs > 1 ? <span className="shrink-0 text-xs text-muted">+{row.pubs - 1} more</span> : null}
                  </span>
                ) : (
                  <button type="button" aria-expanded={Boolean(state)} className="inline-flex items-center gap-1.5 text-left" onClick={(e) => (e.stopPropagation(), toggle(row.key))}>
                    <span aria-hidden className={`inline-block w-3 text-muted transition-transform ${state ? "rotate-90" : ""}`}>▸</span>
                    {group === "affiliate" ? row.key || "(blank)" : row.pub}
                  </button>
                )}
              </td>
              <td className={num}>{row.orders.toLocaleString("en-US")}</td>
              <td className={num}>{formatUsd(row.revenueCents)}</td>
              <td className={num}>
                <Aov revenueCents={row.revenueCents} orders={row.orders} />
              </td>
            </tr>
            {state ? (
              <tr className="border-b border-line bg-canvas">
                <td colSpan={columns} className="px-3 pb-4 pt-2 sm:pl-8">
                  {state === "loading" ? <p className="text-sm text-muted">Loading…</p> : state === "error" ? <p className="text-sm text-[#912018]">The breakdown could not be loaded.</p> : <Breakdown rows={state} group={group} />}
                </td>
              </tr>
            ) : null}
          </Fragment>
        );
      })}
    </tbody>
  );
}
