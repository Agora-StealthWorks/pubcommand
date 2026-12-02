import { Badge } from "@pubcommand/ui";
import type { ReactNode } from "react";
import Link from "next/link";
import { TableScroll } from "@/components/table-scroll";
import { Flash } from "@/components/ui";
import {
  DIRECTORY_TIERS, DIRECTORY_TIER_LABELS, DIRECTORY_TIER_TONE, NO_FILTERS, directoryHref, formatMailDate, mailDateLabel, mailedAgainText,
  type DirectoryFilters, type DirectoryQuery, type DirectoryRow, type DirectoryScope, type DirectorySort,
} from "../directory-core";
import { BUCKET_SOURCE_LABEL, type BucketSource, type RegistryOptions } from "../registry-core";
import { CascadeSelect } from "./cascade-select";
import { letterGrade, rankGrade } from "../grades";
import { GRADE_LEGEND } from "./format";

/** What PromoDirectory shows: the same shape listDirectory returns. */
export type DirectoryViewResult = {
  rows: DirectoryRow[];
  total: number;
  page: number;
  pages: number;
  scope?: DirectoryScope;
  sharing?: boolean;
  options: { publishers: string[]; publications: string[]; registry?: RegistryOptions; organizations?: { id: string; label: string }[]; brands?: { id: string; label: string }[]; types?: { id: string; label: string }[] };
};

const BAND_TONE = { high: "ok", middle: "neutral", low: "warn" } as const;
const BAND_LABEL = { high: "High", middle: "Middle", low: "Low" } as const;
/** "A- · High": the letter grade first, when the percentile is known. */
export const predictedLabel = (p: { band: keyof typeof BAND_LABEL; percentile?: number }) => (typeof p.percentile === "number" ? `${letterGrade(p.band, p.percentile)} · ${BAND_LABEL[p.band]}` : BAND_LABEL[p.band]);
/** "B+ · Upper": the result's letter grade first, when the pull rank is known. */
export const resultLabel = (row: { tier: keyof typeof DIRECTORY_TIER_LABELS; rank: number | null | undefined }) => {
  const grade = rankGrade(row.rank);
  return grade ? `${grade} · ${DIRECTORY_TIER_LABELS[row.tier]}` : DIRECTORY_TIER_LABELS[row.tier];
};

function typeLabel(row: DirectoryRow): string {
  // A type that is its own group (Pro) or not graded: its own name, read from the linked publication.
  if (row.publicationType?.ungraded) return row.publicationType.label;
  if (row.bucket === "front_end") return "Front-end";
  if (row.bucket === "back_end") return "Back-end";
  return row.promoType || "—";
}

/**
 * Own promos open their record; on an organization site market and shared promos open the read-only profile. In the
 * console every row (any organization's, market promos included) opens the full record with every control.
 */
export const rowHref = (row: Pick<DirectoryRow, "id" | "scope">, inConsole = false) =>
  inConsole ? `/promo-studio/${row.id}` : row.scope === "market" ? `/promo-studio/market/${row.id}` : row.scope === "shared" ? `/promo-studio/shared/${row.id}` : `/promo-studio/${row.id}`;

/** "Monument Traders Alliance · The Oxford Group" (console, and other organizations' shared rows), or the brand only (own rows). */
const ownerLine = (row: DirectoryRow, withOrg: boolean) =>
  [row.brandName, withOrg || row.scope === "shared" ? row.organizationName : null].filter(Boolean).join(" · ");

/** The mail date cell: Reporting's mail date, or the planned / approximate one greyed, with any re-mailings below. */
function MailDateCell({ date }: { date: DirectoryRow["mailDate"] }) {
  if (!date) return <span className="text-muted">—</span>;
  const again = mailedAgainText(date);
  return (
    <span title={`${mailDateLabel(date)}${again ? `. ${again}` : ""}`}>
      <span className={date.source === "reporting" ? undefined : "italic text-muted"}>{formatMailDate(date.value)}</span>
      {date.source === "promo" ? <span className="block text-xs text-muted">planned</span> : null}
      {date.source === "testbed" || date.source === "run_start" ? <span className="block text-xs text-muted">approx.</span> : null}
      {date.later?.length ? <span className="block text-xs text-muted">again {date.later.map(formatMailDate).join(", ")}</span> : null}
    </span>
  );
}

/** The card's second line on phones: publisher, pub · code, type, mail date (only what is known). */
function cardMeta(row: DirectoryRow): string[] {
  const pub = [row.publication, row.creativeCode].filter(Boolean).join(" · ");
  return [row.publisher, pub || null, typeLabel(row) === "—" ? null : typeLabel(row), row.mailDate ? formatMailDate(row.mailDate.value) : null, row.hasCopy === false ? "Copy needed" : null].filter((part): part is string => Boolean(part));
}

const control = "pc-control min-h-11 text-sm";
/** Phones: selects two per row; from 768px they sit in one wrapping row. */
const select = `${control} w-full md:w-auto`;
const BAND_FILTER = { high: "Predicted High", middle: "Predicted Middle", low: "Predicted Low", none: "Not predicted" } as const;
const CLEAR_SCOPE_FILTERS = { publisher: "", publication: "", publisherId: "", publicationId: "", guruId: "", org: "", brand: "" } as const;

/** The Promo Directory: header with Ours / Market and Upload, filters, and the table (cards on phones). */
export function PromoDirectory({
  query,
  result,
  brandName,
  writable,
  error,
  notice,
  console: inConsole = false,
  sharingOn = true,
}: {
  query: DirectoryQuery;
  result: DirectoryViewResult;
  /** The organization's name ("Every promo of …"). */
  brandName: string;
  writable: boolean;
  error?: string;
  notice?: string;
  /** The admin console: the complete collection (All promos / Market), with Organization and Brand columns. */
  console?: boolean;
  /** The platform sharing switch: shows the "Shared by other organizations" tab. */
  sharingOn?: boolean;
}) {
  const scope: DirectoryScope = result.scope ?? query.scope;
  const market = scope === "market";
  const own = scope === "ours" || scope === "all";
  const f = query.filters;
  const orgs = result.options.organizations ?? [];
  // An organization's list: "Ours" first, then other organizations sharing promos (and "Other organizations").
  const othersShown = !inConsole && orgs.some((o) => o.id !== "ours");
  const brands = result.options.brands ?? [];
  // Organizations do not see the "Organization · Brand" column (Stephen, 2026-12-02); the console keeps it.
  const showOwner = inConsole;
  const oursOnly = f.org === "ours";
  // Active filters, each a chip that removes itself.
  const chip = (key: keyof DirectoryFilters, label: string) => ({ key, label, href: directoryHref(query, { filters: { [key]: "" } }) });
  const reg = result.options.registry;
  const sel = reg?.selection ?? { publisherId: f.publisherId, publicationId: f.publicationId, guruId: f.guruId };
  const labelOf = (list: { id: string; label: string }[] | undefined, id: string) => list?.find((o) => o.id === id)?.label ?? "…";
  const chips = [
    f.q ? chip("q", `“${f.q}”`) : null,
    f.publisher ? chip("publisher", f.publisher) : null,
    f.publication ? chip("publication", `Pub ${f.publication}`) : null,
    sel.publisherId ? { key: "publisherId" as const, label: labelOf(reg?.publishers, sel.publisherId), href: directoryHref(query, { filters: { publisherId: "", publicationId: "" } }) } : null,
    sel.publicationId ? chip("publicationId", labelOf(reg?.publications, sel.publicationId)) : null,
    sel.guruId ? chip("guruId", `Guru: ${labelOf(reg?.gurus, sel.guruId)}`) : null,
    f.type ? chip("type", result.options.types?.find((t) => t.id === f.type)?.label ?? (f.type === "front_end" ? "Front-end" : f.type === "back_end" ? "Back-end" : f.type)) : null,
    f.tier ? chip("tier", f.tier === "none" ? "No result yet" : `Tier: ${DIRECTORY_TIER_LABELS[f.tier]}`) : null,
    f.band ? chip("band", BAND_FILTER[f.band]) : null,
    f.org ? { key: "org" as const, label: f.org === "ours" ? "Ours only" : f.org === "others" ? "Other organizations" : labelOf(orgs, f.org), href: directoryHref(query, { filters: { org: "", brand: "" } }) } : null,
    f.brand ? chip("brand", labelOf(brands, f.brand)) : null,
    f.copy ? chip("copy", f.copy === "has" ? "Has copy" : "Missing copy") : null,
    f.links ? chip("links", "Missing publisher or guru") : null,
    f.from ? chip("from", `Mailed from ${formatMailDate(f.from)}`) : null,
    f.to ? chip("to", `Mailed to ${formatMailDate(f.to)}`) : null,
  ].filter((c): c is NonNullable<typeof c> => c !== null);
  const filtered = chips.length > 0;
  const segment = (on: boolean) =>
    `inline-flex min-h-9 items-center rounded-md px-4 text-sm font-semibold ${on ? "bg-white text-ink shadow-sm" : "text-muted hover:text-ink"}`;
  const sortLink = (sort: DirectorySort, label: string) => {
    const on = query.sort === sort || (sort === "mail_desc" && query.sort === "mail_asc");
    const next: DirectorySort = sort === "mail_desc" && query.sort === "mail_desc" ? "mail_asc" : sort;
    const arrow = on ? (query.sort === "mail_asc" ? " ↑" : " ↓") : "";
    return (
      <Link href={directoryHref(query, { sort: next })} className={`hover:text-ink ${on ? "text-ink" : ""}`}>
        {label}
        {arrow}
      </Link>
    );
  };
  const first = result.total === 0 ? 0 : (result.page - 1) * 50 + 1;
  const last = Math.min(result.page * 50, result.total);

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">Promo Directory</h1>
          <p className="mt-1 text-sm text-muted">
            {market
              ? "Market promos captured by PubCommand staff. Read-only: open one to read its review and prediction."
              : inConsole
                ? "The complete collection: every promo of every organization and brand, and the market library."
                : sharingOn
                  ? `Every promo of ${brandName} (all brands) and the promos other organizations share, in one list. Other organizations' promos are marked with their name and open read-only: grades and results, never revenue.`
                  : `Every promo of ${brandName}, all brands. Open one to see its review, prediction and results.`}
          </p>
        </div>
        {writable && own ? (
          <Link href="/promo-studio/new" className="inline-flex min-h-11 items-center rounded-md bg-accent px-4 text-sm font-semibold text-white hover:opacity-90">
            + Upload promo
          </Link>
        ) : null}
      </div>

      <div className="mt-4">
        <Flash error={error} notice={notice} />
      </div>

      {/* The filter bar sits directly on top of the table. Phones: full-width search, selects two per row, Apply full width. */}
      <form action="/promo-studio" className="grid grid-cols-2 gap-2 rounded-t-xl border border-line bg-white p-3 md:flex md:flex-wrap md:items-center" aria-label="Search and filter promos">
        <nav className="col-span-2 flex max-w-full shrink-0 flex-wrap justify-self-start rounded-lg border border-line bg-canvas p-1" aria-label="Whose promos">
          <Link href={directoryHref(query, { scope: inConsole ? "all" : "ours", filters: CLEAR_SCOPE_FILTERS })} className={segment(own)} aria-current={own ? "page" : undefined}>
            {inConsole ? "All promos" : "Promos"}
          </Link>
          <Link href={directoryHref(query, { scope: "market", filters: CLEAR_SCOPE_FILTERS })} className={segment(market)} aria-current={market ? "page" : undefined}>
            Market
          </Link>
        </nav>
        {!inConsole && own && othersShown ? (
          <Link
            href={directoryHref(query, { filters: { org: oursOnly ? "" : "ours", brand: "" } })}
            aria-pressed={oursOnly}
            className={`inline-flex min-h-11 items-center justify-center rounded-md border px-3 text-sm font-semibold ${oursOnly ? "border-accent bg-[#dbe7ff] text-[#1e3a8a]" : "border-line bg-white text-muted hover:text-ink"}`}
          >
            Ours only
          </Link>
        ) : null}
        {scope !== "ours" ? <input type="hidden" name="scope" value={scope} /> : null}
        <input name="q" defaultValue={f.q} placeholder="Search title, publisher, guru, code" aria-label="Search promos" className={`${control} col-span-2 w-full md:w-64 md:min-w-[16rem] md:flex-1`} />
        {/* Publisher, publication and guru come from the Publications registry and cascade: a publisher limits the
            publications and gurus, a publication sets its publisher and limits the gurus, a guru limits the rest. */}
        {f.publisher ? <input type="hidden" name="publisher" value={f.publisher} /> : null}
        {f.publication ? <input type="hidden" name="pub" value={f.publication} /> : null}
        {/* The organization and brand filters are console-only (Stephen, 2026-12-02); organizations keep "Ours only". */}
        {inConsole && orgs.length ? (
          <CascadeSelect name="org" defaultValue={f.org} clears={["brand"]} aria-label="Organization" className={select}>
            <option value="">{inConsole ? "All organizations" : "Organization: all"}</option>
            {orgs.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
            {othersShown ? <option value="others">Other organizations</option> : null}
          </CascadeSelect>
        ) : null}
        {inConsole && brands.length ? (
          <CascadeSelect name="brand" defaultValue={f.brand} aria-label="Brand" className={select}>
            <option value="">All brands</option>
            {brands.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
          </CascadeSelect>
        ) : null}
        <CascadeSelect name="pid" defaultValue={sel.publisherId} clears={["pubid"]} aria-label="Publisher" className={select}>
          <option value="">All publishers</option>
          {(reg?.publishers ?? []).map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
        </CascadeSelect>
        <CascadeSelect name="pubid" defaultValue={sel.publicationId} aria-label="Publication" className={select}>
          <option value="">All publications</option>
          {(reg?.publications ?? []).map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
        </CascadeSelect>
        <CascadeSelect name="guru" defaultValue={sel.guruId} aria-label="Guru" className={select}>
          <option value="">All gurus</option>
          {(reg?.gurus ?? []).map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
        </CascadeSelect>
        <select name="type" defaultValue={f.type} aria-label="Publication type" className={select}>
          <option value="">Any type</option>
          {(result.options.types ?? [{ id: "front_end", label: "Front-end" }, { id: "back_end", label: "Back-end" }]).map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
        </select>
        <select name="tier" defaultValue={f.tier} aria-label="Tier" className={select}>
          <option value="">Any tier</option>
          {DIRECTORY_TIERS.map((t) => <option key={t} value={t}>{DIRECTORY_TIER_LABELS[t]}</option>)}
          <option value="none">No result yet</option>
        </select>
        <select name="band" defaultValue={f.band} aria-label="Predicted" className={select}>
          <option value="">Any prediction</option>
          <option value="high">High</option>
          <option value="middle">Middle</option>
          <option value="low">Low</option>
          <option value="none">Not predicted</option>
        </select>
        <select name="copy" defaultValue={f.copy} aria-label="Copy" className={select}>
          <option value="">Copy: any</option>
          <option value="has">Has copy</option>
          <option value="missing">Missing copy</option>
        </select>
        {inConsole ? (
          <select name="links" defaultValue={f.links} aria-label="Publisher and guru" className={select}>
            <option value="">Publisher and guru: any</option>
            <option value="missing">Missing publisher or guru</option>
          </select>
        ) : null}
        <select name="sort" defaultValue={query.sort} aria-label="Sort" className={select}>
          <option value="mail_desc">Newest mail date</option>
          <option value="mail_asc">Oldest mail date</option>
          <option value="title">Title A–Z</option>
          <option value="tier">Best tier first</option>
        </select>
        <span className="col-span-2 flex w-full items-center gap-1 text-xs text-muted md:w-auto">
          <label htmlFor="dir-from" className="shrink-0">Mailed</label>
          <input id="dir-from" name="from" type="month" defaultValue={f.from} aria-label="Mail date from" className={`${control} min-w-0 flex-1 md:w-40 md:flex-none`} />
          <label htmlFor="dir-to" className="shrink-0">to</label>
          <input id="dir-to" name="to" type="month" defaultValue={f.to} aria-label="Mail date to" className={`${control} min-w-0 flex-1 md:w-40 md:flex-none`} />
        </span>
        <button type="submit" className="col-span-2 inline-flex min-h-11 w-full items-center justify-center rounded-md border border-line bg-white px-4 text-sm font-semibold hover:bg-canvas md:w-auto">
          Apply
        </button>
      </form>
      <div className="flex flex-wrap items-center gap-2 border-x border-line bg-white px-3 pb-2 text-xs">
        {chips.map((chip) => (
          <Link key={chip.key} href={chip.href} className="inline-flex min-h-8 items-center gap-1 rounded-full border border-[#b2ccff] bg-[#eef4ff] px-3 font-semibold text-[#1e3a8a] hover:bg-[#dbe7ff]" aria-label={`Remove filter ${chip.label}`}>
            {chip.label}
            <span aria-hidden>×</span>
          </Link>
        ))}
        {chips.length ? (
          <Link href={directoryHref(query, { filters: NO_FILTERS })} className="inline-flex min-h-8 items-center font-semibold text-accent hover:underline">
            Clear filters
          </Link>
        ) : null}
        <span className={`${chips.length ? "ml-auto" : ""} py-1 text-muted`}>
          {result.total === 0 ? "No promos" : `${first}–${last} of ${result.total} promo${result.total === 1 ? "" : "s"}`}
        </span>
      </div>

      {result.rows.length === 0 ? (
        <div className="rounded-b-xl border border-line bg-white p-6 text-sm text-muted">
          {filtered
            ? "No promos match. Try a shorter search or clear the filters."
            : market
              ? "No market promos yet."
              : "No promos yet. Press + Upload promo to add your first one."}
        </div>
      ) : (
        <>
        {/* Phones (below 768px): one tappable card per promo instead of the wide table. */}
        <ul className="divide-y divide-line overflow-hidden rounded-b-xl border border-line bg-white md:hidden" aria-label="Promos">
          {result.rows.map((row) => (
            <li key={row.id}>
              <Link href={rowHref(row, inConsole)} className="flex items-start gap-3 px-3 py-3 hover:bg-canvas">
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold leading-snug text-ink [overflow-wrap:anywhere]">
                    {row.title}
                    {row.orgOnly ? (
                    <span className="ml-1 inline-flex align-middle text-muted" title="Only your organization can see this promo" aria-label="Only your organization can see this promo">
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>
                    </span>
                  ) : null}
                  </span>
                  {row.gurus.length ? <span className="block truncate text-xs text-muted">{row.gurus.join(", ")}</span> : null}
                  {(showOwner || row.scope === "shared") && ownerLine(row, true) ? <span className="block truncate text-xs text-muted">{ownerLine(row, true)}</span> : null}
                  <span className="mt-1 block text-xs text-muted [overflow-wrap:anywhere]">{cardMeta(row).join(" · ")}</span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1">
                  {row.publicationType?.ungraded ? (
                    <span className="text-xs text-muted" title={row.publicationType.reason ?? undefined}>Not graded</span>
                  ) : row.tier ? <Badge tone={DIRECTORY_TIER_TONE[row.tier]}>{resultLabel({ tier: row.tier, rank: row.pull?.rank })}</Badge> : null}
                  {row.prediction ? (
                    <Badge tone={BAND_TONE[row.prediction.band]}>
                      {predictedLabel(row.prediction)}
                      {row.prediction.backtest ? " · backtest" : ""}
                    </Badge>
                  ) : null}
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <div className="hidden overflow-hidden rounded-b-xl border border-line bg-white md:block">
          <TableScroll>
            <table className="w-full min-w-[64rem] text-sm [overflow-wrap:normal]">
              <thead className="border-b border-line bg-canvas text-left text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className="min-w-[14rem] px-3 py-2 font-semibold">{sortLink("title", "Promo")}</th>
                  {showOwner ? <th scope="col" className="px-2 py-2 font-semibold">{inConsole || othersShown ? "Organization · Brand" : "Brand"}</th> : null}
                  <th scope="col" className="px-2 py-2 font-semibold">Publisher</th>
                  <th scope="col" className="px-2 py-2 font-semibold">Pub</th>
                  <th scope="col" className="px-2 py-2 font-semibold">Creative code</th>
                  <th scope="col" className="px-2 py-2 font-semibold">Publication type</th>
                  <th scope="col" className="px-2 py-2 font-semibold">{sortLink("mail_desc", "Mail date")}</th>
                  <th scope="col" className="px-2 py-2 font-semibold">{sortLink("tier", "Tier")}</th>
                  <th scope="col" className="px-3 py-2 font-semibold">Predicted</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {result.rows.map((row) => {
                  const href = rowHref(row, inConsole);
                  return (
                    <tr key={row.id} className="relative hover:bg-canvas">
                      <td className="min-w-[14rem] max-w-[22rem] px-3 py-2.5">
                        {/* The title link covers the whole row, so a click anywhere opens the profile. */}
                        <Link href={href} className="line-clamp-2 font-semibold leading-snug text-ink after:absolute after:inset-0 after:content-[''] hover:text-accent">
                          {row.title}
                        </Link>
                        {row.orgOnly ? (
                    <span className="relative z-10 ml-1 inline-flex align-middle text-muted" title="Only your organization can see this promo" aria-label="Only your organization can see this promo">
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>
                    </span>
                  ) : null}
                        {row.gurus.length ? <span className={`block truncate text-xs text-muted ${row.legacy?.gurus ? "italic" : ""}`}>{row.gurus.join(", ")}</span> : null}
                        {!showOwner && row.scope === "shared" && ownerLine(row, true) ? <span className="block truncate text-xs text-muted">{ownerLine(row, true)} · read-only</span> : null}
                        {row.hasCopy === false && row.scope !== "shared" ? <span className="block text-xs font-medium text-[#b54708]" title="No copy yet: open the promo to upload or paste it">Copy needed</span> : null}
                        {row.missingLinks && inConsole ? <span className="block text-xs font-medium text-[#b54708]" title="Open the promo to add its publisher and guru">Needs publisher and guru</span> : null}
                      </td>
                      {showOwner ? (
                        <td className="min-w-[10rem] max-w-[14rem] px-2 py-2.5 text-xs">
                          {(inConsole || row.scope === "shared") && row.organizationName ? <span className="block truncate font-medium text-ink">{row.organizationName}</span> : null}
                          <span className="block truncate text-muted">{row.brandName ?? "—"}</span>
                          {row.scope === "shared" ? <span className="block text-[11px] text-muted">read-only</span> : null}
                        </td>
                      ) : null}
                      <td className="min-w-[7rem] px-2 py-2.5">{row.publisher ? <Legacy on={row.legacy?.publisher}>{row.publisher}</Legacy> : <span className="text-muted">—</span>}</td>
                      <td className="whitespace-nowrap px-2 py-2.5 font-mono text-xs">{row.publication ? <Legacy on={row.legacy?.publication}>{row.publication}</Legacy> : <span className="text-muted">—</span>}</td>
                      <td className="whitespace-nowrap px-2 py-2.5 font-mono text-xs">{row.creativeCode ?? <span className="text-muted">—</span>}</td>
                      <td className="whitespace-nowrap px-2 py-2.5" title={row.typeSource ? BUCKET_SOURCE_LABEL[row.typeSource as BucketSource] : undefined}>{typeLabel(row)}</td>
                      <td className="whitespace-nowrap px-2 py-2.5">
                        <MailDateCell date={row.mailDate} />
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5">
                        {row.publicationType?.ungraded ? (
                          <span className="text-muted" title={row.publicationType.reason ?? undefined}>Not graded</span>
                        ) : row.tier ? (
                          <Badge tone={DIRECTORY_TIER_TONE[row.tier]} title="Real results: how it pulled against promos sent to the same lists">{resultLabel({ tier: row.tier, rank: row.pull?.rank })}</Badge>
                        ) : (
                          <span className="text-muted" title="No result yet">—</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        {row.prediction ? (
                          <span className="inline-flex items-center gap-1.5">
                            <Badge tone={BAND_TONE[row.prediction.band]}>{predictedLabel(row.prediction)}</Badge>
                            {row.prediction.backtest ? <span className="text-xs text-muted" title="Scored after the promo mailed, so it is a backtest, not a forecast">backtest</span> : null}
                          </span>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableScroll>
        </div>
        </>
      )}

      {result.pages > 1 ? (
        <nav className="mt-3 flex items-center justify-between gap-2 text-sm" aria-label="Pages">
          {result.page > 1 ? (
            <Link href={directoryHref(query, { page: result.page - 1 })} className="inline-flex min-h-11 items-center rounded-md border border-line bg-white px-3 font-semibold hover:bg-canvas">← Previous</Link>
          ) : <span />}
          <span className="text-muted">Page {result.page} of {result.pages}</span>
          {result.page < result.pages ? (
            <Link href={directoryHref(query, { page: result.page + 1 })} className="inline-flex min-h-11 items-center rounded-md border border-line bg-white px-3 font-semibold hover:bg-canvas">Next →</Link>
          ) : <span />}
        </nav>
      ) : null}
      <p className="mt-3 text-xs text-muted">Grades: {GRADE_LEGEND}</p>
    </div>
  );
}

/** Legacy promo text (not linked to the Publications registry yet): shown greyed and in italics. */
function Legacy({ on, children }: { on: boolean | undefined; children: ReactNode }) {
  return on ? (
    <span className="italic text-muted" title="Not linked to the Publications registry yet">
      {children}
    </span>
  ) : (
    <>{children}</>
  );
}
