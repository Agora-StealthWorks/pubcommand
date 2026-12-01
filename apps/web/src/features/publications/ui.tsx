import { Badge } from "@pubcommand/ui";
import Link from "next/link";
import type { ReactNode } from "react";
import { TableScroll } from "@/components/table-scroll";
import { EMAIL_TYPE_LABELS, FEED_LABELS, PUBLISHER_TYPE_LABELS, type Feed, type IspyEmailType, type PublisherType } from "../../../../../modules/ispy/index";
import { DIRECTORY_TIER_TONE, formatMailDate } from "../promo-model/directory-core";
import { predictedLabel, resultLabel } from "../promo-model/ui/directory-view";
import { NO_RECORD_FILTERS, recordsHref, type RecordFilters, type Ref } from "./records-core";
import type { ProfilePromo, RecentEmail } from "./records";
import type { RecordLinks } from "./urls";

/** Shared pieces of the console's Publications record pages: directory filter bar and list, profile sections. */

const control = "pc-control min-h-11 text-sm";
const select = `${control} w-full md:w-auto`;

export const feedLabel = (feed: string) => FEED_LABELS[feed as Feed] ?? feed;
/** "1 promo", "2,340 emails". */
export const plural = (n: number | undefined, noun: string) => `${(n ?? 0).toLocaleString("en-US")} ${noun}${n === 1 ? "" : "s"}`;
export const typeLabel = (type: string) => PUBLISHER_TYPE_LABELS[type as PublisherType] ?? type;

/** The filter bar on top of a directory: search, feed, publisher, type, linked to an organization. */
export function RecordFilterBar({
  base,
  filters,
  noun,
  publishers,
  feeds,
  types,
  shown,
  total,
  hidden = {},
}: {
  /** Extra query values the form keeps (a page's own filters: role, Needs mapping…). */
  hidden?: Record<string, string>;
  base: string;
  filters: RecordFilters;
  noun: string;
  publishers?: Ref[];
  feeds: string[];
  types: string[];
  shown: number;
  total: number;
}) {
  const f = filters;
  const chip = (key: keyof RecordFilters, label: string) => ({ key, label, href: recordsHref(base, f, { [key]: "" }) });
  const chips = [
    f.q ? chip("q", `“${f.q}”`) : null,
    f.feed ? chip("feed", feedLabel(f.feed)) : null,
    f.publisher ? chip("publisher", publishers?.find((p) => p.id === f.publisher)?.name ?? "Publisher") : null,
    f.type ? chip("type", typeLabel(f.type)) : null,
    f.linked ? chip("linked", f.linked === "yes" ? "Linked to an organization" : "Not linked to an organization") : null,
  ].filter((c): c is NonNullable<typeof c> => c !== null);
  return (
    <>
      <form action={base} className="grid grid-cols-2 gap-2 rounded-t-xl border border-line bg-white p-3 md:flex md:flex-wrap md:items-center" aria-label={`Search and filter ${noun}`}>
        {Object.entries(hidden).filter(([, v]) => v).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        <input name="q" defaultValue={f.q} placeholder="Search name, alias or code" aria-label={`Search ${noun}`} className={`${control} col-span-2 w-full md:w-64 md:min-w-[16rem] md:flex-1`} />
        <select name="feed" defaultValue={f.feed} aria-label="Feed" className={select}>
          <option value="">All feeds</option>
          {feeds.map((x) => <option key={x} value={x}>{feedLabel(x)}</option>)}
        </select>
        {publishers ? (
          <select name="publisher" defaultValue={f.publisher} aria-label="Publisher" className={select}>
            <option value="">All publishers</option>
            {publishers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        ) : null}
        <select name="type" defaultValue={f.type} aria-label="Type" className={select}>
          <option value="">Any type</option>
          {types.map((t) => <option key={t} value={t}>{typeLabel(t)}</option>)}
        </select>
        <select name="linked" defaultValue={f.linked} aria-label="Linked to an organization" className={select}>
          <option value="">Linked or not</option>
          <option value="yes">Linked to an organization</option>
          <option value="no">Not linked</option>
        </select>
        <button type="submit" className="col-span-2 inline-flex min-h-11 w-full items-center justify-center rounded-md border border-line bg-white px-4 text-sm font-semibold hover:bg-canvas md:w-auto">
          Apply
        </button>
      </form>
      <div className="flex flex-wrap items-center gap-2 border-x border-line bg-white px-3 pb-2 text-xs">
        {chips.map((c) => (
          <Link key={c.key} href={c.href} className="inline-flex min-h-8 items-center gap-1 rounded-full border border-[#b2ccff] bg-[#eef4ff] px-3 font-semibold text-[#1e3a8a] hover:bg-[#dbe7ff]" aria-label={`Remove filter ${c.label}`}>
            {c.label}
            <span aria-hidden>×</span>
          </Link>
        ))}
        {chips.length ? (
          <Link href={recordsHref(base, NO_RECORD_FILTERS)} className="inline-flex min-h-8 items-center font-semibold text-accent hover:underline">
            Clear filters
          </Link>
        ) : null}
        <span className={`${chips.length ? "ml-auto" : ""} py-1 text-muted`}>
          {shown === total ? `${total} ${noun}` : `${shown} of ${total} ${noun}`}
        </span>
      </div>
    </>
  );
}

export type ListItem = {
  id: string;
  href: string;
  title: string;
  /** Under the title (aliases, codes). */
  sub?: string;
  /** Table cells after the name column, in header order. */
  cells: ReactNode[];
  /** Phones: one line under the title. */
  meta: string[];
  badge?: ReactNode;
};

/** A row's tick box for bulk actions (BulkBar keeps the phone and table copies of a row in step). */
function RowCheck({ form, item }: { form: string; item: ListItem }) {
  return (
    <label className="relative z-10 -my-2 inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center">
      <input type="checkbox" name="ids" value={item.id} form={form} data-bulk={form} aria-label={`Select ${item.title}`} className="h-4 w-4" />
    </label>
  );
}

/**
 * A directory: a table from 768px, one tappable card per record on phones. With `select` (a bulk form's id), each row
 * gets a tick box submitted with that form, and the table header a "select all on this page" box.
 */
export function RecordList({ label, headers, items, empty, select }: { label: string; headers: { title: string; right?: boolean }[]; items: ListItem[]; empty: string; select?: string }) {
  if (!items.length) return <div className="rounded-b-xl border border-line bg-white p-6 text-sm text-muted">{empty}</div>;
  return (
    <>
      <ul className="divide-y divide-line overflow-hidden rounded-b-xl border border-line bg-white md:hidden" aria-label={label}>
        {items.map((item) => (
          <li key={item.id} className="flex items-start">
            {select ? <span className="pl-1 pt-1"><RowCheck form={select} item={item} /></span> : null}
            <Link href={item.href} className="flex min-w-0 flex-1 items-start gap-3 px-3 py-3 hover:bg-canvas">
              <span className="min-w-0 flex-1">
                <span className="block font-semibold leading-snug text-ink [overflow-wrap:anywhere]">{item.title}</span>
                {item.sub ? <span className="block truncate text-xs text-muted">{item.sub}</span> : null}
                <span className="mt-1 block text-xs text-muted [overflow-wrap:anywhere]">{item.meta.filter(Boolean).join(" · ")}</span>
              </span>
              {item.badge ? <span className="shrink-0">{item.badge}</span> : null}
            </Link>
          </li>
        ))}
      </ul>
      <div className="hidden overflow-hidden rounded-b-xl border border-line bg-white md:block">
        <TableScroll>
          <table className="w-full min-w-[56rem] text-sm">
            <thead className="border-b border-line bg-canvas text-left text-xs uppercase tracking-wide text-muted">
              <tr>
                {select ? (
                  <th scope="col" className="w-12 py-2 pl-2">
                    <label className="inline-flex min-h-8 min-w-8 cursor-pointer items-center justify-center">
                      <input type="checkbox" data-bulk-all={select} aria-label="Select all on this page" className="h-4 w-4" />
                    </label>
                  </th>
                ) : null}
                {headers.map((h, i) => (
                  <th key={h.title} scope="col" className={`${i === 0 ? "px-3" : "px-2"} py-2 font-semibold ${h.right ? "text-right" : ""}`}>{h.title}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {items.map((item) => (
                <tr key={item.id} className="relative hover:bg-canvas">
                  {select ? <td className="w-12 py-2.5 pl-2"><RowCheck form={select} item={item} /></td> : null}
                  <td className="max-w-[22rem] px-3 py-2.5">
                    {/* The name link covers the whole row: a click anywhere opens the profile. */}
                    <Link href={item.href} className="block truncate font-semibold text-ink after:absolute after:inset-0 after:content-[''] hover:text-accent">
                      {item.title}
                    </Link>
                    {item.sub ? <span className="block truncate text-xs text-muted">{item.sub}</span> : null}
                  </td>
                  {item.cells.map((cell, i) => (
                    <td key={i} className={`px-2 py-2.5 ${headers[i + 1]?.right ? "text-right tabular-nums" : ""}`}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      </div>
    </>
  );
}

/** A profile's header: what it is, its name, a line of facts and its actions. */
export function ProfileHeader({ kind, title, sub, actions, children }: { kind: string; title: string; sub?: ReactNode; actions?: ReactNode; children?: ReactNode }) {
  return (
    <header className="flex flex-col gap-2">
      <Link href={`/publications/${kind === "Guru" ? "gurus" : kind === "Brand" ? "brands" : kind === "Publication" ? "publications" : "publishers"}`} className="text-sm font-semibold text-accent hover:underline">
        ← All {kind === "Guru" ? "gurus" : `${kind.toLowerCase()}s`}
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">{kind}</p>
          <h2 className="text-xl font-semibold tracking-tight [overflow-wrap:anywhere]">{title}</h2>
          {sub ? <div className="mt-1 text-sm text-muted">{sub}</div> : null}
        </div>
        {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
      </div>
      {children}
    </header>
  );
}

export function Section({ id, title, count, children, note }: { id?: string; title: string; count?: number | string; note?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} className="min-w-0 rounded-lg border border-line bg-white p-4">
      <h3 className="flex flex-wrap items-baseline gap-2 text-sm font-semibold uppercase tracking-wide text-muted">
        {title}
        {count !== undefined ? <span className="rounded-full bg-canvas px-2 text-xs font-semibold normal-case text-ink">{count}</span> : null}
      </h3>
      {note ? <p className="mt-1 text-xs text-muted">{note}</p> : null}
      <div className="mt-3">{children}</div>
    </section>
  );
}

export function Facts({ items }: { items: [string, ReactNode][] }) {
  const shown = items.filter(([, v]) => v !== null && v !== undefined && v !== "");
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
      {shown.map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="text-xs font-semibold text-muted">{k}</dt>
          <dd className="[overflow-wrap:anywhere]">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export const btnSm = "inline-flex min-h-11 items-center justify-center rounded-md border border-line bg-white px-3 text-sm font-semibold hover:bg-canvas";
export const linkCls = "font-semibold text-accent hover:underline";

/** A short list of linked records (chips that open their profiles). */
export function RefChips({ items, href, empty = "None yet." }: { items: (Ref & { extra?: string })[]; href: (id: string) => string; empty?: string }) {
  if (!items.length) return <p className="text-sm text-muted">{empty}</p>;
  return (
    <ul className="flex flex-wrap gap-2">
      {items.map((r) => (
        <li key={r.id}>
          <Link href={href(r.id)} className="inline-flex min-h-9 items-center gap-1 rounded-full border border-line bg-white px-3 text-sm font-semibold hover:bg-canvas">
            {r.name}
            {r.extra ? <span className="font-normal text-muted">{r.extra}</span> : null}
          </Link>
        </li>
      ))}
    </ul>
  );
}

const day = (d: Date) => d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });

/** Recent emails (newest first), each opening its iSpy email page. */
export function EmailList({ emails, count, capped, note }: { emails: RecentEmail[]; count: number; capped?: boolean; note?: ReactNode }) {
  if (!count) return <p id="emails" className="rounded-lg border border-line bg-white px-4 py-3 text-sm text-muted"><strong className="text-ink">Emails:</strong> none captured yet.</p>;
  return (
    <Section id="emails" title="Emails" count={`${count.toLocaleString("en-US")}${capped ? "+" : ""}`} note={note ?? (count > emails.length ? `The newest ${emails.length}.` : undefined)}>
      {emails.length ? (
        <ul className="divide-y divide-line">
          {emails.map((e) => (
            <li key={e.id}>
              <Link href={`/ispy/mail/${e.id}`} className="flex flex-col gap-0.5 py-2 hover:bg-canvas sm:flex-row sm:items-baseline sm:gap-3">
                <span className="shrink-0 text-xs tabular-nums text-muted sm:w-28">{day(e.receivedAt)}</span>
                <span className="min-w-0 flex-1 font-semibold [overflow-wrap:anywhere]">{e.subject || "(no subject)"}</span>
                <span className="text-xs text-muted">
                  {[EMAIL_TYPE_LABELS[e.emailType as IspyEmailType] ?? e.emailType, e.publication?.name, e.list?.name].filter(Boolean).join(" · ")}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">No emails yet.</p>
      )}
    </Section>
  );
}

const BAND_TONE = { high: "ok", middle: "neutral", low: "warn" } as const;

/** Recent promos (newest first): results tier and prediction band from the Promo Model, never money. */
export function PromoList({ promos, count, links }: { promos: ProfilePromo[]; count: number; links: RecordLinks }) {
  return (
    <Section id="promos" title="Promos" count={count.toLocaleString("en-US")} note={count > promos.length ? `The newest ${promos.length}. Open the Promo Directory for all of them.` : undefined}>
      {promos.length ? (
        <ul className="divide-y divide-line">
          {promos.map((p) => {
            const href = links.promo(p);
            const external = href.startsWith("http");
            return (
              <li key={p.id}>
                <a href={href} {...(external ? { target: "_blank", rel: "noreferrer" } : {})} className="flex items-start gap-3 py-2 hover:bg-canvas">
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold [overflow-wrap:anywhere]">{p.title}</span>
                    <span className="block text-xs text-muted [overflow-wrap:anywhere]">
                      {[
                        p.organization?.name,
                        p.publication,
                        p.creativeCode,
                        p.bucket === "front_end" ? "Front-end" : p.bucket === "back_end" ? "Back-end" : null,
                        p.mailDate ? `Mailed ${formatMailDate(p.mailDate.value)}` : null,
                        p.gurus.length ? p.gurus.join(", ") : null,
                      ].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1">
                    {p.tier ? <Badge tone={DIRECTORY_TIER_TONE[p.tier]}>{resultLabel({ tier: p.tier, rank: p.pull?.rank })}</Badge> : null}
                    {p.prediction ? <Badge tone={BAND_TONE[p.prediction.band]}>{predictedLabel(p.prediction)}{p.prediction.backtest ? " · backtest" : ""}</Badge> : null}
                  </span>
                </a>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-muted">No promos linked yet.</p>
      )}
    </Section>
  );
}
