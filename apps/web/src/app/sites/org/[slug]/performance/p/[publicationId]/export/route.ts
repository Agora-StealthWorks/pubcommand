import { trackAccess } from "@/features/trackrecord/context";
import { brandServices, tradesFor } from "@/features/trackrecord/record/data";
import { csvCell } from "../../../../../../../../../../../modules/performance/positions";

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
const num = (v: number | null, digits = 4) => (v == null ? "" : Number(v.toFixed(digits)).toString());

/** Every trade of a publication's record as CSV, with the same filters as the page. */
export async function GET(request: Request, { params }: { params: Promise<{ slug: string; publicationId: string }> }) {
  const { slug, publicationId } = await params;
  const access = await trackAccess("performance.read", slug);
  if (!access.ok) return new Response("Not found", { status: 404 });
  const entry = (await brandServices(access.scope.organizationId, access.scope.brandId, { includeInactive: true })).find((e) => e.publication.id === publicationId);
  if (!entry?.service) return new Response("Not found", { status: 404 });
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? "").trim().toUpperCase();
  const portfolio = url.searchParams.get("portfolio");
  const editor = url.searchParams.get("editor");
  const result = url.searchParams.get("result");
  const trades = ((await tradesFor(access.scope.organizationId, [entry.service.id])).get(entry.service.id) ?? [])
    .filter((t) => !q || t.symbol.includes(q) || t.underlying.includes(q) || t.name.toUpperCase().includes(q))
    .filter((t) => !portfolio || t.portfolio === portfolio)
    .filter((t) => !editor || t.editor === editor)
    .filter((t) => (result === "win" ? (t.returnPct ?? 0) > 0 : result === "loss" ? t.status === "CLOSED" && (t.returnPct ?? 0) <= 0 : true));
  const lines = [
    ["Status", "Trade", "Symbol", "Portfolio", "Editor", "Side", "Opened", "Closed", "Days", "Entry", "Exit", "Return %", "Weight", "Benchmark same days %"].join(","),
    ...trades.map((t) =>
      [t.status, t.name, t.symbol, t.portfolio, t.editor ?? "", t.side, day(t.openDate), day(t.closeDate), t.holdDays ?? "", num(t.entryPrice), num(t.exitPrice), t.returnPct == null ? "" : num(t.returnPct * 100, 2), t.weight, t.benchReturnPct == null ? "" : num(t.benchReturnPct * 100, 2)]
        .map(csvCell)
        .join(","),
    ),
  ];
  const name = `${entry.publication.code || "track-record"}-trades.csv`.replace(/[^A-Za-z0-9._-]/g, "_");
  return new Response(`${lines.join("\n")}\n`, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"` } });
}
