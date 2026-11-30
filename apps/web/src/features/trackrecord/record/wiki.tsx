import Link from "next/link";
import { tenantDb } from "@pubcommand/db";
import { PERIOD_LABELS, statsByGroup, statsByPeriod, todayNY, type PeriodKey } from "../../../../../../modules/performance/record-stats";
import { headlineTrades, KIND_LABELS, pct, signedPct, statInput, toneClass, tradesFor } from "./data";
import { Section } from "@/features/wiki/ui";
import { isTrackRecordBrand } from "./scope";
import { SourceBadge } from "./ui";

const SHOWN: PeriodKey[] = ["month", "year", "inception"];

/**
 * The Track Record summary on a Wiki publication page: closed trades, win rate and average return for the month,
 * year and since inception, and each editor's numbers when the publication shows them. Nothing when the
 * publication has no record. The full record link shows only to people who can open Track Record.
 */
export async function WikiTrackRecord({ organizationId, publicationId, canOpen }: { organizationId: string; publicationId: string; canOpen: boolean }) {
  const service = await tenantDb(organizationId).trackRecordService.findFirst({ where: { publicationId } });
  if (!service || service.source === "NONE") return null;
  // Finance brands only: a health or general brand never shows a track record.
  const brand = await tenantDb(organizationId).brand.findFirst({ where: { id: service.brandId }, select: { name: true, niche: true } });
  if (!brand || !isTrackRecordBrand(brand)) return null;
  const trades = headlineTrades(service, (await tradesFor(organizationId, [service.id])).get(service.id) ?? []).map(statInput);
  if (!trades.length) return null;
  const today = todayNY();
  const stats = statsByPeriod(trades, today);
  const editors = service.byEditor ? statsByGroup(trades, (t) => t.editor, "inception", today) : [];
  const avg = (s: (typeof stats)[PeriodKey]) => (service.weighted ? s.weightedAvgReturn : s.avgReturn);
  const best = stats.year.best;
  return (
    <Section
      title="Track Record"
      action={
        canOpen ? (
          <Link href={`/performance/p/${publicationId}`} className="text-sm text-accent hover:underline">
            Full record
          </Link>
        ) : null
      }
    >
      <p className="mb-2 flex flex-wrap items-center gap-2 text-xs text-muted">
        <SourceBadge source={service.source} /> {KIND_LABELS[service.kind]}
        {service.weighted ? " · weighted average" : ""}
        {service.lastSyncAt ? ` · as of ${service.lastSyncAt.toISOString().slice(0, 10)}` : ""}
      </p>
      <div className="pc-scroll">
        <table className="w-full min-w-[420px] text-sm tabular-nums">
          <thead>
            <tr className="border-b border-line text-left text-xs text-muted">
              <th className="py-1.5 pr-3 font-medium" />
              {SHOWN.map((p) => (
                <th key={p} className="px-2 py-1.5 text-right font-medium">
                  {PERIOD_LABELS[p]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-line/70">
              <th scope="row" className="py-1.5 pr-3 text-left font-medium">
                Closed trades
              </th>
              {SHOWN.map((p) => (
                <td key={p} className="px-2 py-1.5 text-right">
                  {stats[p].closed}
                </td>
              ))}
            </tr>
            <tr className="border-b border-line/70">
              <th scope="row" className="py-1.5 pr-3 text-left font-medium">
                Win rate
              </th>
              {SHOWN.map((p) => (
                <td key={p} className="px-2 py-1.5 text-right">
                  {pct(stats[p].winRate)}
                </td>
              ))}
            </tr>
            <tr>
              <th scope="row" className="py-1.5 pr-3 text-left font-medium">
                {service.weighted ? "Weighted avg. return" : "Average return"}
              </th>
              {SHOWN.map((p) => (
                <td key={p} className={`px-2 py-1.5 text-right font-semibold ${toneClass(avg(stats[p]))}`}>
                  {signedPct(avg(stats[p]))}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      {best ? (
        <p className="mt-2 text-sm text-muted">
          Best trade this year: <span className="font-medium text-ink">{best.name}</span> <span className={`font-semibold ${toneClass(best.returnPct)}`}>{signedPct(best.returnPct)}</span>
        </p>
      ) : null}
      {editors.length > 1 ? (
        <ul className="mt-2 space-y-1 text-sm">
          {editors.map((e) => (
            <li key={e.group} className="flex flex-wrap justify-between gap-2">
              <span className="font-medium">{e.group}</span>
              <span className="tabular-nums text-muted">
                {e.stats.closed} closed · {pct(e.stats.winRate)} win rate · <span className={toneClass(service.weighted ? e.stats.weightedAvgReturn : e.stats.avgReturn)}>{signedPct(service.weighted ? e.stats.weightedAvgReturn : e.stats.avgReturn)}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </Section>
  );
}
