import { aiConfigured } from "@pubcommand/ai";
import { platformTx, rawPrisma } from "@pubcommand/db";
import { Button } from "@pubcommand/ui";
import Link from "next/link";
import { TableScroll } from "@/components/table-scroll";
import { Denied, Flash } from "@/components/ui";
import { askMcpAdvisorAction } from "@/features/agents/advisor-actions";
import { ADVISOR_PERIODS, advisorFacts, advisorReportStale, pickAdvisorDays, type AdvisorAdvice, type AdvisorFinding, type AdvisorSeverity } from "@/features/agents/advisor";
import { superAdminCtx } from "@/features/agents/platform-access";
import { AutoRefresh } from "@/features/calendar/auto-refresh";
import { StatTile, when } from "@/features/usage/parts";

export const dynamic = "force-dynamic";

const SEVERITY: Record<AdvisorSeverity, { label: string; className: string }> = {
  high: { label: "High", className: "bg-[#fef3f2] text-[#b42318] border-[#fecdca]" },
  medium: { label: "Medium", className: "bg-[#fffaeb] text-[#93370d] border-[#fedf89]" },
  low: { label: "Low", className: "bg-[#eff8ff] text-[#175cd3] border-[#b2ddff]" },
  info: { label: "Info", className: "bg-canvas text-muted border-line" },
};

const th = "whitespace-nowrap px-3 py-2 text-left text-xs font-semibold text-muted";
const td = "whitespace-nowrap px-3 py-2 align-middle tabular-nums";
const rate = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 1000) / 10}%` : "—");
const count = (n: number) => n.toLocaleString("en-US");

function Badge({ severity }: { severity: AdvisorSeverity }) {
  return <span className={`inline-flex shrink-0 self-start items-center rounded-full border px-2 py-0.5 text-xs font-semibold ${SEVERITY[severity].className}`}>{SEVERITY[severity].label}</span>;
}

function Findings({ findings }: { findings: AdvisorFinding[] }) {
  if (!findings.length) return <p className="text-sm text-muted">Nothing to report.</p>;
  return (
    <ul className="divide-y divide-line rounded-xl border border-line bg-white">
      {findings.map((finding, index) => (
        <li key={index} className="flex gap-3 px-4 py-3">
          <Badge severity={finding.severity} />
          <div className="min-w-0 text-sm">
            <p className="break-words [overflow-wrap:anywhere]">{finding.finding}</p>
            {finding.fix ? <p className="mt-1 text-muted">Fix: {finding.fix}</p> : null}
          </div>
        </li>
      ))}
    </ul>
  );
}

function Advice({ advice }: { advice: AdvisorAdvice }) {
  return (
    <div className="space-y-4">
      <p className="text-sm leading-relaxed">{advice.summary}</p>
      {advice.actions.length ? (
        <div>
          <h3 className="text-sm font-semibold">What to do</h3>
          <ol className="mt-2 space-y-3">
            {advice.actions.map((action, index) => (
              <li key={index} className="flex gap-3 text-sm">
                <Badge severity={action.priority} />
                <div className="min-w-0">
                  <p className="font-medium">{action.title}</p>
                  {action.why && action.why.replace(/\.$/, "") !== action.title.replace(/\.$/, "") ? <p className="mt-0.5 text-muted">Why: {action.why}</p> : null}
                  {action.how ? <p className="mt-0.5">How: {action.how}</p> : null}
                </div>
              </li>
            ))}
          </ol>
        </div>
      ) : null}
      {advice.risks.length ? (
        <div>
          <h3 className="text-sm font-semibold">Risks</h3>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
            {advice.risks.map((risk, index) => (
              <li key={index}>{risk}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

/** Console → AI Models → MCP Advisor: how the AI Agents MCP server is doing, and the advisor's advice. Super admins only. */
export default async function McpAdvisorPage({ searchParams }: { searchParams: Promise<{ days?: string; error?: string; notice?: string }> }) {
  const ctx = await superAdminCtx();
  if (!ctx) return <Denied title="Only super admins can open the MCP Advisor" />;
  const query = await searchParams;
  const days = pickAdvisorDays(query.days);
  const [facts, reports] = await Promise.all([
    advisorFacts({ days }),
    platformTx((tx) => tx.mcpAdvisorReport.findMany({ orderBy: { createdAt: "desc" }, take: 8, select: { id: true, createdAt: true, updatedAt: true, createdById: true, periodDays: true, status: true, advice: true, model: true, error: true } })),
  ]);
  const latest = reports[0] ?? null;
  const stale = latest ? advisorReportStale(latest.status, latest.updatedAt) : false;
  const busy = Boolean(latest && !stale && (latest.status === "queued" || latest.status === "running"));
  const shown = reports.find((report) => report.status === "done" && report.advice) ?? null;
  const advice = (shown?.advice as AdvisorAdvice | null) ?? null;
  const askers = await rawPrisma().user.findMany({ where: { id: { in: reports.map((report) => report.createdById).filter((id): id is string => Boolean(id)) } }, select: { id: true, name: true, email: true } });
  const asker = new Map(askers.map((user) => [user.id, user.name || user.email]));
  const { totals } = facts;

  return (
    <div className="min-w-0 space-y-5">
      <Flash error={query.error} notice={query.notice} />

      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <p className="text-muted">How AI agents use the MCP server: what fails, what is refused, what is slow and what is unused.</p>
        <nav className="flex gap-1" aria-label="Period">
          {ADVISOR_PERIODS.map((d) => (
            <Link
              key={d}
              href={d === 7 ? "/ai-models/mcp-advisor" : `/ai-models/mcp-advisor?days=${d}`}
              aria-current={d === days ? "page" : undefined}
              className={`rounded-md px-2.5 py-1 text-xs font-medium ${d === days ? "bg-[#dbe7ff] text-[#1e3a8a]" : "text-muted hover:bg-canvas"}`}
            >
              {d} days
            </Link>
          ))}
        </nav>
      </div>

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatTile label="Calls" value={count(totals.calls)} />
        <StatTile label="Errors" value={rate(totals.errors, totals.calls)} hint={totals.errors ? `${count(totals.errors)} calls` : undefined} />
        <StatTile label="Refused (access)" value={count(totals.denied)} />
        <StatTile label="Rate-limited" value={count(totals.rateLimited)} />
        <StatTile label="Active agents" value={count(totals.activeAgents)} hint={`of ${count(totals.agents)} agents`} />
        {facts.refusedWhileOff ? <StatTile label="Refused (switched off)" value={count(facts.refusedWhileOff)} hint="emergency off switch" /> : null}
      </section>

      <section className="rounded-xl border border-line bg-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">The advisor&apos;s advice</h2>
            <p className="text-sm text-muted">
              {shown ? `Written ${when(shown.createdAt)} from the last ${shown.periodDays} days${shown.createdById ? "" : " (nightly)"}.` : "No report yet."} A new report is also written every night.
            </p>
          </div>
          <form action={askMcpAdvisorAction}>
            <input type="hidden" name="days" value={days} />
            <Button type="submit" disabled={busy}>
              {busy ? "Working…" : "Ask the advisor"}
            </Button>
          </form>
        </div>
        {busy ? (
          <div className="mt-3 flex items-center gap-3 rounded-lg border border-[#c7d7fe] bg-[#eef4ff] px-3 py-2 text-sm text-[#1e3a8a]">
            <span className="h-3 w-3 animate-spin rounded-full border-2 border-[#1e3a8a] border-t-transparent" aria-hidden />
            Reading the call log and writing the advice. This page updates by itself.
            <AutoRefresh />
          </div>
        ) : null}
        {latest?.status === "failed" || stale ? (
          <p className="mt-3 rounded-md border border-[#fedf89] bg-[#fffaeb] px-3 py-2 text-sm text-[#93370d]">{stale ? "The last report was interrupted. Ask again." : `The last report failed: ${latest?.error}`}</p>
        ) : null}
        {advice?.fallback ? (
          <p className="mt-3 text-xs text-muted">{aiConfigured() ? "The AI request failed, so this advice comes straight from the findings." : "No AI key is set, so this advice comes straight from the findings."}</p>
        ) : null}
        {advice ? (
          <div className="mt-4">
            <Advice advice={advice} />
          </div>
        ) : null}
      </section>

      <section>
        <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted">Findings, last {days} days</h2>
        <Findings findings={facts.findings} />
      </section>

      {facts.tools.length ? (
        <section className="rounded-xl border border-line bg-white">
          <h2 className="px-4 pt-3 text-sm font-semibold">Busiest tools</h2>
          <TableScroll>
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr>
                  <th className={th}>Tool</th>
                  <th className={`${th} text-right`}>Calls</th>
                  <th className={`${th} text-right`}>Errors</th>
                  <th className={`${th} text-right`}>Refused</th>
                  <th className={`${th} text-right`}>Average time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {facts.tools.slice(0, 12).map((tool) => (
                  <tr key={tool.tool}>
                    <td className="px-3 py-2 font-mono text-xs">{tool.tool}</td>
                    <td className={`${td} text-right`}>{count(tool.calls)}</td>
                    <td className={`${td} text-right`}>{rate(tool.errors, tool.calls)}</td>
                    <td className={`${td} text-right`}>{count(tool.denied)}</td>
                    <td className={`${td} text-right`}>{tool.avgMs >= 1000 ? `${(tool.avgMs / 1000).toFixed(1)} s` : `${tool.avgMs} ms`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        </section>
      ) : null}

      {reports.length ? (
        <section>
          <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted">Earlier reports</h2>
          <ul className="divide-y divide-line rounded-xl border border-line bg-white text-sm">
            {reports.map((report) => (
              <li key={report.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
                <span>
                  {when(report.createdAt)} · {report.periodDays} days · {report.createdById ? (asker.get(report.createdById) ?? "A super admin") : "Nightly"}
                </span>
                <span className="text-muted">
                  {report.status === "done" ? ((report.advice as AdvisorAdvice | null)?.fallback ? "Done (no AI)" : "Done") : advisorReportStale(report.status, report.updatedAt) ? "Interrupted" : report.status === "failed" ? "Failed" : "Working"}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
