"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ALL_GROUPS_BAR, currentHourET, FONT_HREF, groupStyle, hourLabel, money, SANS, SERIF, short, STAGE_BG, timeET, type GroupStyle } from "./style";
import type { AllGroups, GroupTotal, LiveBoard, PromoRow, RankedRow } from "./types";

/** Joe's Live Boards (Reporting → Joe's Live Boards): the all-groups dashboard and one group's live board. */

const POLL_MS = 60_000;

/** The page's data, refreshed once a minute while the tab is visible. */
function usePoll<T>(initial: T, refresh: () => Promise<T>): { data: T; failed: boolean } {
  const [data, setData] = useState(initial);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let stop = false;
    const tick = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const next = await refresh();
        if (!stop) {
          setData(next);
          setFailed(false);
        }
      } catch {
        if (!stop) setFailed(true);
      }
    };
    const timer = setInterval(tick, POLL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      stop = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [refresh]);
  return { data, failed };
}

const caps = "text-[11px] font-medium uppercase tracking-[0.18em] text-white/55";
const panel = "rounded-2xl border border-white/10 bg-[#1e2327]/90 p-4 sm:p-5";

function Stage({ children }: { children: React.ReactNode }) {
  return (
    <div className="-mx-4 min-w-0 rounded-none px-4 py-8 text-white sm:mx-0 sm:rounded-2xl sm:px-6" style={{ background: STAGE_BG, backgroundColor: "#16191c", fontFamily: SANS }}>
      {/* React hoists this into <head>; Georgia is the fallback when Google Fonts is blocked. */}
      <link rel="stylesheet" href={FONT_HREF} precedence="default" />
      <div className="mx-auto w-full max-w-[960px]">{children}</div>
    </div>
  );
}

function LiveBadge({ checkedAt, failed }: { checkedAt: string; failed: boolean }) {
  return (
    <div className="flex flex-wrap items-center justify-center gap-3 text-[11px] font-medium uppercase tracking-[0.16em]">
      <span className={`rounded-md border px-2 py-0.5 font-bold ${failed ? "border-[#f5a524]/40 bg-[#f5a524]/10 text-[#f5c26b]" : "border-[#e5484d]/40 bg-[#e5484d]/15 text-[#ff8b8f]"}`}>
        <span className="mr-1 inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-current align-middle" aria-hidden="true" />
        {failed ? "Reconnecting" : "Live"}
      </span>
      <span className="text-white/75">Updated {timeET(checkedAt)}</span>
      <span className="text-white/60">Today · midnight–11:59pm Eastern</span>
    </div>
  );
}

function HourBars({ hours, color, title = "Revenue by hour" }: { hours: number[]; color: string; title?: string }) {
  const max = Math.max(...hours, 1);
  const step = max <= 4000 ? 1000 : max <= 20000 ? 5000 : max <= 40000 ? 10000 : Math.ceil(max / 4 / 10000) * 10000;
  const top = Math.ceil(max / step) * step;
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  const now = currentHourET();
  return (
    <section className={panel}>
      <h2 className="text-xl font-semibold italic" style={{ fontFamily: SERIF }}>
        {title}
      </h2>
      <p className={`${caps} mt-0.5 !text-[10px]`}>Eastern time · today</p>
      <div className="mt-4 flex gap-2">
        <div className="relative h-44 w-8 shrink-0 text-right text-[10px] text-white/60" aria-hidden="true">
          {ticks.map((t) => (
            <span key={t} className="absolute right-0 -translate-y-1/2" style={{ bottom: `${(t / top) * 100}%` }}>
              {short(t)}
            </span>
          ))}
        </div>
        <div className="min-w-0 flex-1">
          <div className="relative h-44">
            {ticks.map((t) => (
              <div key={t} className="absolute inset-x-0 border-t border-white/[0.07]" style={{ bottom: `${(t / top) * 100}%` }} aria-hidden="true" />
            ))}
            <ol className="absolute inset-0 grid items-end gap-[3px] sm:gap-1" style={{ gridTemplateColumns: "repeat(24, minmax(0, 1fr))" }}>
              {hours.map((value, h) => (
                <li key={h} className="relative flex h-full flex-col justify-end">
                  <span className="sr-only">
                    {hourLabel(h)}: {money(value)}
                  </span>
                  {value > 0 ? <span className="mb-0.5 hidden text-center text-[9px] leading-none text-white/80 sm:block">{short(value)}</span> : null}
                  <span className="block w-full rounded-t-[2px]" style={{ height: `${(value / top) * 100}%`, minHeight: value > 0 ? 2 : 0, background: h > now ? "transparent" : color }} />
                </li>
              ))}
            </ol>
          </div>
          <div className="mt-1.5 grid text-center text-[9px] text-white/60 sm:text-[10px]" style={{ gridTemplateColumns: "repeat(24, minmax(0, 1fr))" }} aria-hidden="true">
            {hours.map((_, h) => (
              <span key={h} className={`whitespace-nowrap ${h % 3 ? "invisible sm:visible" : ""}`}>
                {hourLabel(h)}
              </span>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

function Wordmark({ style, size = "md" }: { style: GroupStyle; size?: "md" | "lg" }) {
  const cls = size === "lg" ? "text-4xl sm:text-5xl" : "text-2xl";
  if (style.wordmarkStyle === "serif")
    return (
      <span className={`${cls} font-semibold tracking-[0.06em]`} style={{ fontFamily: SERIF, fontVariant: "small-caps" }}>
        {style.wordmark}
      </span>
    );
  if (style.wordmarkStyle === "sans") return <span className={`${cls} font-medium tracking-tight`}>{style.wordmark}</span>;
  return <span className={`${cls} font-bold tracking-[0.08em]`}>{style.wordmark}</span>;
}

function GroupCard({ group, boardBase }: { group: GroupTotal; boardBase: string }) {
  const style = groupStyle(group.id, group.name);
  return (
    <article className="flex min-h-[230px] flex-col overflow-hidden rounded-2xl border border-white/10 shadow-lg" style={{ background: style.bg }} aria-label={group.name}>
      <div className="flex h-[84px] items-center justify-center border-b border-white/15 bg-gradient-to-b from-white/[0.06] to-transparent px-4 text-center">
        <Wordmark style={style} />
      </div>
      <div className="flex flex-1 flex-col px-5 pb-5 pt-4">
        <p className={`${caps} ${group.id === "banyan" ? "!text-white" : "!text-white/75"}`}>{group.feedLabel || "Orders"}</p>
        {group.connected && group.ok ? (
          <>
            <p className="mt-2 text-[44px] font-semibold leading-none tracking-[-0.02em]" style={{ fontFamily: SERIF }}>
              {money(group.revenue)}
            </p>
            <p className={`mt-1 text-xs ${group.id === "banyan" ? "text-white" : "text-white/70"}`}>
              {group.orders.toLocaleString("en-US")} {group.orders === 1 ? "order" : "orders"}
            </p>
            <div className="mt-auto pt-4">
              {group.hasBoard ? (
                <Link href={`${boardBase}/${group.id}`} className="inline-flex min-h-10 items-center text-[11px] font-medium uppercase tracking-[0.16em] text-white/85 hover:text-white">
                  View board →
                </Link>
              ) : group.locked ? (
                <span className="text-[11px] font-medium uppercase tracking-[0.16em] text-white/60" title="Only this organization's members can open its full board.">
                  🔒 Board locked
                </span>
              ) : null}
            </div>
          </>
        ) : (
          <div className="mt-3">
            <span className="inline-flex w-full items-center gap-2 rounded-full border border-white/25 px-3 py-1 text-[11px] font-medium uppercase tracking-[0.14em] text-white/85">
              <span className="h-1.5 w-1.5 rounded-full bg-[#f5c26b]" aria-hidden="true" />
              {group.connected ? "Feed problem" : "Coming online"}
            </span>
            {group.note ? <p className="mt-2 text-xs text-white/60">{group.note}</p> : null}
          </div>
        )}
      </div>
    </article>
  );
}

/** Every group: the grand total, revenue by hour, one card each (Joe's "Agora Dash"). */
export function AllGroupsBoard({ initial, refresh, boardBase, title = "The Agora Companies" }: { initial: AllGroups; refresh: () => Promise<AllGroups>; boardBase: string; title?: string }) {
  const { data, failed } = usePoll(initial, refresh);
  const live = data.groups.filter((g) => g.connected && g.ok).length;
  const counted = data.groups.filter((g) => g.id !== "validea" || g.connected).length;
  return (
    <Stage>
      <div className="text-center">
        <p className={caps}>Joe&apos;s Live Boards</p>
        <div className="mt-3">
          <LiveBadge checkedAt={data.checkedAt} failed={failed} />
        </div>
        <h1 className="mt-5 text-3xl font-semibold sm:text-4xl" style={{ fontFamily: SERIF }}>
          {title}
        </h1>
      </div>
      <section className={`${panel} mt-6 py-8 text-center`} aria-label="Today's revenue">
        <p className="text-[clamp(40px,13vw,108px)] font-semibold leading-none tracking-[-0.02em]" style={{ fontFamily: SERIF }}>
          {money(data.total)}
        </p>
        <p className="mt-2 text-xs text-white/60">
          <strong className="text-white/85">{data.totalOrders.toLocaleString("en-US")}</strong> orders across {live} of {counted} groups
        </p>
      </section>
      <div className="mt-5">
        <HourBars hours={data.hours} color={ALL_GROUPS_BAR} />
      </div>
      <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {data.groups.map((group) => (
          <GroupCard key={group.id} group={group} boardBase={boardBase} />
        ))}
      </div>
      <p className="mt-6 text-xs leading-relaxed text-white/60">
        Each number is today&apos;s revenue for that group, in Eastern time. The hourly chart adds up the groups whose feed gives hourly numbers; batch totals only show on their card. A locked board shows its top-line numbers to everyone and its full board only to that organization. Figures refresh about once a minute.
      </p>
    </Stage>
  );
}

function RankedList({ title, rows, color }: { title: string; rows: RankedRow[]; color: string }) {
  const max = Math.max(...rows.map((r) => r.revenue), 1);
  return (
    <section className={panel}>
      <h2 className="text-xl font-semibold italic" style={{ fontFamily: SERIF }}>
        {title}
      </h2>
      <p className={`${caps} mt-0.5 !text-[10px]`}>By revenue today</p>
      {rows.length ? (
        <ol className="mt-3 space-y-1.5">
          {rows.map((row, i) => (
            <li key={`${row.name}-${i}`} className="relative overflow-hidden rounded-lg">
              <span className="absolute inset-y-0 left-0 rounded-lg" style={{ width: `${Math.max(8, (row.revenue / max) * 100)}%`, background: `linear-gradient(90deg, ${color}40, ${color}14)` }} aria-hidden="true" />
              <div className="relative flex items-center gap-3 px-3 py-1.5">
                <span className="w-4 shrink-0 text-center text-xs text-white/60">{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{row.name}</p>
                  <p className="text-[11px] text-white/55">
                    {row.orders} {row.orders === 1 ? "order" : "orders"}
                  </p>
                </div>
                <span className="shrink-0 text-base font-semibold" style={{ fontFamily: SERIF }}>
                  {money(row.revenue)}
                </span>
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <p className="mt-3 text-sm text-white/50">No orders yet today.</p>
      )}
    </section>
  );
}

type SortKey = "campaign" | "code" | "linkName" | "source" | "method" | "orders" | "revenue";
const COLUMNS: { key: SortKey; label: string; right?: boolean }[] = [
  { key: "campaign", label: "Campaign" },
  { key: "code", label: "Promo code" },
  { key: "linkName", label: "Link to promo" },
  { key: "source", label: "Source" },
  { key: "method", label: "Method" },
  { key: "orders", label: "Orders", right: true },
  { key: "revenue", label: "Revenue", right: true },
];

function PromoTable({ rows, color }: { rows: PromoRow[]; color: string }) {
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "revenue", dir: -1 });
  const sorted = useMemo(() => {
    const out = [...rows];
    out.sort((a, b) => {
      const x = a[sort.key];
      const y = b[sort.key];
      const cmp = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
      return cmp * sort.dir;
    });
    return out;
  }, [rows, sort]);
  const click = (key: SortKey) => setSort((s) => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: key === "orders" || key === "revenue" ? -1 : 1 }));
  return (
    <section className={panel}>
      <h2 className="text-xl font-semibold italic" style={{ fontFamily: SERIF }}>
        Orders by promo code
      </h2>
      <p className={`${caps} mt-0.5 !text-[10px]`}>Today · top {rows.length} by revenue · click a column to sort</p>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[760px] text-left text-[13px]">
          <thead>
            <tr className="border-b border-white/10">
              {COLUMNS.map((c) => (
                <th key={c.key} scope="col" className={`px-2.5 py-2 ${c.right ? "text-right" : ""}`} aria-sort={sort.key === c.key ? (sort.dir === 1 ? "ascending" : "descending") : undefined}>
                  <button type="button" onClick={() => click(c.key)} className={`inline-flex min-h-10 items-center gap-1 text-[11px] font-medium uppercase tracking-[0.12em] ${sort.key === c.key ? "text-white" : "text-white/55 hover:text-white/80"}`}>
                    {c.label}
                    {sort.key === c.key ? <span style={{ color }}>{sort.dir === 1 ? "↑" : "↓"}</span> : null}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.map((p, i) => (
              <tr key={`${p.code}-${p.source}-${i}`} className="border-b border-white/[0.06] last:border-0">
                <td className="whitespace-nowrap px-2.5 py-2.5 text-white/80">{p.campaign || "—"}</td>
                <td className="whitespace-nowrap px-2.5 py-2.5 font-mono text-[12px]" style={{ color }}>
                  {p.promoId ? (
                    <Link href={p.promoHref ?? `/promo-studio/${p.promoId}`} className="underline decoration-dotted underline-offset-2" title={`Open in Promo Analyzer: ${p.promoTitle ?? ""}`}>
                      {p.code || "—"}
                    </Link>
                  ) : (
                    p.code || "—"
                  )}
                </td>
                <td className="max-w-[220px] truncate px-2.5 py-2.5 font-mono text-[12px]">
                  {p.url ? (
                    <a href={p.url} target="_blank" rel="noopener noreferrer" className="underline decoration-white/25 underline-offset-2" style={{ color }} title={p.linkName}>
                      {p.linkName || "Open"} ↗
                    </a>
                  ) : (
                    <span className="text-white/60">—</span>
                  )}
                </td>
                <td className="max-w-[200px] truncate px-2.5 py-2.5 text-white/85" title={p.source}>
                  {p.source || "—"}
                </td>
                <td className="whitespace-nowrap px-2.5 py-2.5 text-white/60">{p.method || "—"}</td>
                <td className="px-2.5 py-2.5 text-right tabular-nums">{p.orders}</td>
                <td className="whitespace-nowrap px-2.5 py-2.5 text-right font-bold tabular-nums">{money(p.revenue)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length ? <p className="py-4 text-sm text-white/50">No orders yet today.</p> : null}
      </div>
    </section>
  );
}

/** One group's live board (Joe's Oxford "Live Order Tracker"). */
export function GroupBoard({ id, name, initial, refresh, backHref, note }: { id: string; name: string; initial: LiveBoard; refresh: () => Promise<LiveBoard>; backHref: string; note: string }) {
  const { data, failed } = usePoll(initial, refresh);
  const style = groupStyle(id, name);
  return (
    <Stage>
      <div className="mb-4">
        <Link href={backHref} className="inline-flex min-h-10 items-center text-[11px] font-medium uppercase tracking-[0.16em] text-white/60 hover:text-white">
          ← Joe&apos;s Live Boards
        </Link>
      </div>
      <div className="text-center">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-white/15 text-2xl font-bold shadow-lg" style={{ background: style.bg, fontFamily: SERIF }} aria-hidden="true">
          {name.slice(0, 1)}
        </div>
        <h1 className="mt-4 text-4xl font-semibold tracking-[0.04em] sm:text-5xl" style={{ fontFamily: SERIF, fontVariant: "small-caps" }}>
          {name}
        </h1>
        <p className={`${caps} mt-1 !tracking-[0.3em]`}>Live order tracker</p>
        <div className="mt-3">
          <LiveBadge checkedAt={data.checkedAt} failed={failed} />
        </div>
      </div>
      <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <section className="rounded-2xl border border-white/10 p-5" style={{ background: `linear-gradient(135deg, ${style.bg}cc, #1e2327 85%)` }}>
          <p className={caps}>Revenue today — so far</p>
          <p className="mt-2 text-[48px] font-semibold leading-none tracking-[-0.02em] sm:text-[56px]" style={{ fontFamily: SERIF }}>
            {money(data.revenue)}
          </p>
        </section>
        <section className="rounded-2xl border border-white/10 bg-[#1e2a2e] p-5">
          <p className={caps}>Orders</p>
          <p className="mt-2 text-[48px] font-semibold leading-none sm:text-[56px]" style={{ fontFamily: SERIF }}>
            {data.orders.toLocaleString("en-US")}
          </p>
        </section>
      </div>
      <div className="mt-4">
        <HourBars hours={data.hours} color={style.bar} />
      </div>
      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <RankedList title="Top publications" rows={data.publications} color={style.bar} />
        <RankedList title="Top offers & campaigns" rows={data.offers} color={style.bar} />
      </div>
      <div className="mt-4">
        <PromoTable rows={data.promos} color={style.bar} />
      </div>
      <p className="mt-6 text-xs leading-relaxed text-white/60">{note}</p>
    </Stage>
  );
}

/** A board that cannot be shown (locked, not connected, or the feed failed). */
export function BoardMessage({ title, message, backHref }: { title: string; message: string; backHref: string }) {
  return (
    <Stage>
      <Link href={backHref} className="inline-flex min-h-10 items-center text-[11px] font-medium uppercase tracking-[0.16em] text-white/60 hover:text-white">
        ← Joe&apos;s Live Boards
      </Link>
      <div className="mt-10 pb-10 text-center">
        <h1 className="text-4xl font-semibold" style={{ fontFamily: SERIF }}>
          {title}
        </h1>
        <p className="mx-auto mt-3 max-w-md text-sm text-white/65">{message}</p>
      </div>
    </Stage>
  );
}
