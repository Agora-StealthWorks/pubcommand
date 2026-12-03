"use client";

import Link from "next/link";
import { Fragment, useState } from "react";
import { formatUsd } from "../reporting/format";
import type { CodePromoLink } from "../reporting/promo-links";
import type { MailOffer, MailRow } from "./queries";
import { pct, type MailGroup } from "./view-options";

const td = "px-3 py-2.5 align-top";
const num = "px-3 py-2.5 text-right tabular-nums whitespace-nowrap";

export function dayShort(day: string | null): string {
  return day ? new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : "—";
}

/** Revenue per 1,000 mailed. */
export function rpm(revenueCents: number, mailed: number): string {
  return mailed > 0 ? formatUsd(Math.round((revenueCents / mailed) * 1000)) : "—";
}

/** The small "in Promo Analyzer" mark next to an offer code (same as Sales). */
function PromoMark({ link }: { link: CodePromoLink }) {
  const label = `In Promo Analyzer — open promo: ${link.title}`;
  return (
    <Link href={`/promo-studio/${link.promoId}`} aria-label={label} title={label} className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#dcfae6] text-[11px] text-[#067647] hover:bg-[#abefc6]">
      <span aria-hidden>◆</span>
    </Link>
  );
}

export function SeenBadge({ count }: { count: number }) {
  return count > 0 ? (
    <span className="inline-flex min-h-6 items-center whitespace-nowrap rounded-full bg-[#d6f5df] px-2 text-xs font-bold text-[#14532d]">Seen · {count}</span>
  ) : (
    <span className="inline-flex min-h-6 items-center whitespace-nowrap rounded-full bg-[#eef0f3] px-2 text-xs font-bold text-[#3e4a5c]">Not seen</span>
  );
}

export function OfferTable({ offers, promoLinks }: { offers: MailOffer[]; promoLinks: Record<string, CodePromoLink> }) {
  if (!offers.length) return <p className="text-sm text-muted">No offer lines.</p>;
  return (
    <div className="pc-scroll relative rounded-lg border border-line bg-white">
      <table className="w-full min-w-[32rem] border-collapse text-[13px]">
        <thead>
          <tr className="border-b border-line text-left text-xs text-muted">
            <th className="px-3 py-2 font-semibold">Offer</th>
            <th className="px-3 py-2 font-semibold">Offer owner</th>
            <th className="px-3 py-2 text-right font-semibold">Revenue</th>
            <th className="px-3 py-2 text-right font-semibold" title="Raw link clicks on this offer, repeat clicks and link scanners included">Link clicks</th>
          </tr>
        </thead>
        <tbody>
          {offers.map((o) => (
            <tr key={o.codeKey} className="border-b border-line last:border-0">
              <td className="px-3 py-2">
                <span className="inline-flex items-center gap-1.5">
                  <span className="font-semibold">{o.offerCode}</span>
                  {promoLinks[o.codeKey] ? <PromoMark link={promoLinks[o.codeKey]!} /> : null}
                </span>
                <span className="block text-xs text-muted [overflow-wrap:anywhere]">{o.offerRaw.slice(o.offerCode.length).replace(/^\s*-\s*/, "")}</span>
              </td>
              <td className="px-3 py-2">{o.owner || "—"}</td>
              <td className="px-3 py-2 text-right tabular-nums">{formatUsd(o.revenueCents)}</td>
              <td className="px-3 py-2 text-right tabular-nums">{o.linkClicks.toLocaleString("en-US")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * The Mailings table. Send view: a click opens the send's offer lines (loaded with the page); the subject opens the send.
 * Other views: the row's name filters the report to it and switches to sends.
 */
export function MailingRows({ rows, group, offers, promoLinks, drillQuery }: { rows: MailRow[]; group: MailGroup; offers: Record<string, MailOffer[]>; promoLinks: Record<string, CodePromoLink>; drillQuery: string }) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const send = group === "send";
  const columns = 8;
  if (!rows.length) {
    return (
      <tbody>
        <tr>
          <td colSpan={columns} className="px-3 py-10 text-center text-sm text-muted">
            No sends match these filters.
          </td>
        </tr>
      </tbody>
    );
  }
  return (
    <tbody>
      {rows.map((row) => {
        const expanded = Boolean(open[row.key]);
        const toggle = () => setOpen((o) => ({ ...o, [row.key]: !o[row.key] }));
        return (
          <Fragment key={row.key}>
            <tr className={`border-b border-line hover:bg-canvas ${send ? "cursor-pointer" : ""}`} onClick={send ? toggle : undefined}>
              <td className={`${td} whitespace-nowrap tabular-nums`}>{group === "send" || group === "day" ? dayShort(row.date) : row.sends.toLocaleString("en-US")}</td>
              <td className={td}>
                {send ? (
                  <span className="flex min-w-0 items-start gap-1.5">
                    <button type="button" aria-expanded={expanded} aria-label="Show offers" className="mt-0.5 shrink-0 text-muted" onClick={(e) => (e.stopPropagation(), toggle())}>
                      <span aria-hidden className={`inline-block w-3 transition-transform ${expanded ? "rotate-90" : ""}`}>▸</span>
                    </button>
                    <span className="min-w-0">
                      <Link href={`/reporting/mailings/${row.key}`} onClick={(e) => e.stopPropagation()} className="font-semibold hover:underline [overflow-wrap:anywhere]">
                        {row.label || "(no subject)"}
                      </Link>
                      <span className="block text-xs text-muted [overflow-wrap:anywhere]">
                        {row.detail}
                        {row.campaignType ? ` · ${row.campaignType}` : ""}
                        {row.linked ? "" : " · list not in Publications"}
                      </span>
                    </span>
                  </span>
                ) : (
                  <span className="min-w-0">
                    <Link href={`/reporting/mailings?${drillParams(drillQuery, group, row.key)}`} className="font-semibold hover:underline [overflow-wrap:anywhere]">
                      {row.label || row.key || "(blank)"}
                    </Link>
                    {row.detail ? <span className="block text-xs text-muted [overflow-wrap:anywhere]">{row.detail}</span> : null}
                  </span>
                )}
              </td>
              <td className={num}>{row.mailed.toLocaleString("en-US")}</td>
              <td className={num}>{pct(row.mailed ? row.opens / row.mailed : null)}</td>
              <td className={num}>{pct(row.mailed ? row.clicks / row.mailed : null, 2)}</td>
              <td className={num}>{formatUsd(row.revenueCents)}</td>
              <td className={num}>{rpm(row.revenueCents, row.mailed)}</td>
              <td className={`${td} whitespace-nowrap`}>{send ? <SeenBadge count={row.seen} /> : <span className="tabular-nums">{row.seen.toLocaleString("en-US")}</span>}</td>
            </tr>
            {send && expanded ? (
              <tr className="border-b border-line bg-canvas">
                <td colSpan={columns} className="px-3 pb-4 pt-2 sm:pl-8">
                  <OfferTable offers={offers[row.key] ?? []} promoLinks={promoLinks} />
                </td>
              </tr>
            ) : null}
          </Fragment>
        );
      })}
    </tbody>
  );
}

/** A grouped row's link: the same filters, narrowed to that row, grouped by send. */
function drillParams(base: string, group: MailGroup, key: string): string {
  const params = new URLSearchParams(base);
  if (group === "day") {
    params.set("from", key);
    params.set("to", key);
  } else {
    params.append({ send: "", list: "lst", pub: "pub", sender: "snd", offer: "off", day: "" }[group], key);
  }
  return params.toString();
}
