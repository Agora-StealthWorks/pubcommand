import { Badge } from "@pubcommand/ui";
import { notFound } from "next/navigation";
import { TableScroll } from "@/components/table-scroll";
import { aggregatorContext, feedFor } from "@/features/aggregator/context";
import { runsTab } from "@/features/aggregator/data";

const KIND: Record<string, string> = { scheduled: "Scheduled", manual: "Run now", historical: "Historical" };

export default async function FeedRuns({ params }: { params: Promise<{ slug: string; feedId: string }> }) {
  const { slug, feedId } = await params;
  const context = await aggregatorContext(slug);
  if (!context.ok) notFound();
  const found = await feedFor(context.viewer, feedId);
  if (!found) notFound();
  const runs = await runsTab(context.viewer, found.feed);
  if (!runs.length) return <p className="rounded-xl border border-line bg-white p-6 text-sm text-muted">No runs yet.</p>;
  return (
    <TableScroll>
      <table className="w-full rounded-xl border border-line bg-white text-sm">
        <thead className="text-left text-xs text-muted">
          <tr>
            <th className="p-2">Started (UTC)</th>
            <th className="p-2">Kind</th>
            <th className="p-2">Status</th>
            <th className="p-2 text-right">Found</th>
            <th className="p-2 text-right">New</th>
            <th className="p-2 text-right">Already had</th>
            <th className="p-2 text-right">Failed</th>
            <th className="p-2">Note</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {runs.map((run) => (
            <tr key={run.id}>
              <td className="p-2 whitespace-nowrap">{run.startedAt.toISOString().slice(0, 16).replace("T", " ")}</td>
              <td className="p-2">{KIND[run.kind] ?? run.kind}</td>
              <td className="p-2">{run.status === "DONE" ? <Badge tone="ok">Done</Badge> : run.status === "FAILED" ? <Badge tone="danger">Failed</Badge> : <Badge tone="accent">{run.status === "RUNNING" ? "Running" : run.status}</Badge>}</td>
              <td className="p-2 text-right tabular-nums">{run.found}</td>
              <td className="p-2 text-right tabular-nums">{run.added}</td>
              <td className="p-2 text-right tabular-nums">{run.duplicates}</td>
              <td className="p-2 text-right tabular-nums">{run.failed}</td>
              <td className="pc-break p-2 text-xs text-muted">{run.error ?? run.note ?? ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  );
}
