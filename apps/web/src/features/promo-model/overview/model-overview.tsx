/**
 * Console → Promo Model (top of the Tracking tab): "How the model works": a diagram of the flow from copy to grade
 * and back to tracking, the latest five-period results of each model version, the live tracking number, and what the
 * production model is made of. Server component; plain HTML and CSS (no images), stacks on a phone.
 */
import { TableScroll } from "@/components/table-scroll";
import { loadOverview, type Composition } from "./data";
import { VALIDATION_PARTS, type Cell, type ValidationPart } from "./validation";

export type LiveTracking = { n: number; status: string; r?: number; low?: number; high?: number; minimum: number } | null;

const signed = (r: number | null | undefined) => (r === null || r === undefined ? "—" : `${r < 0 ? "−" : "+"}${Math.abs(r).toFixed(2)}`);
const PART_LABEL: Record<ValidationPart, string> = { final: "Final score", copy: "Copy score", productAverage: "Product average", headToHead: "Head-to-head" };

function Box({ title, children, tone = "plain" }: { title: string; children?: React.ReactNode; tone?: "plain" | "blind" | "code" | "result" }) {
  const toneClass = {
    plain: "border-line bg-white",
    blind: "border-[#fcd34d] bg-[#fffbeb]",
    code: "border-[#c7d2fe] bg-[#eef2ff]",
    result: "border-[#a7f3d0] bg-[#ecfdf5]",
  }[tone];
  return (
    <div className={`min-w-0 rounded-lg border px-3 py-2 ${toneClass}`}>
      <div className="text-sm font-semibold text-ink">{title}</div>
      {children ? <div className="mt-0.5 text-xs leading-snug text-muted">{children}</div> : null}
    </div>
  );
}

const Down = ({ label }: { label?: string }) => (
  <div className="flex items-center justify-center gap-2 py-1 text-xs text-muted" aria-hidden="true">
    <span className="text-lg leading-none">↓</span>
    {label ? <span>{label}</span> : null}
  </div>
);

function Diagram({ c }: { c: Composition | null }) {
  const traits = c?.inputs.traits ?? 74;
  const w = c?.weights ?? { a: 1, b: 1, c: 1, d: 1, productAverage: 2, ph: 2 };
  const times = (n: number) => (n === 1 ? "" : `${n} × `);
  return (
    <figure className="min-w-0" aria-label="How the promo model turns copy into a prediction, and how results come back">
      <div className="grid gap-2 sm:grid-cols-3">
        <Box title="1. Promo copy">PDF, Word file, screenshots or pasted text.</Box>
        <Box title="2. Vision transcription">Scanned pages and screenshots are read into text by AI (only when there is no text).</Box>
        <Box title="3. Clean text">Codes, file name, title and production notes are stripped.</Box>
      </div>
      <Down />
      <div className="rounded-xl border-2 border-dashed border-[#f59e0b] p-2">
        <p className="mb-2 text-xs font-semibold text-[#92400e]">
          Blind zone: readers get only the cleaned copy, the launch month and front-end/back-end. Never results, sales, codes, titles or Brain notes
          (checked by an automated test).
        </p>
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
          <Box tone="blind" title="Full reading">
            {c?.questions.r1 ?? 50} questions on the whole promo (lead, idea, proof, offer, close).
          </Box>
          <Box tone="blind" title="Second reading">
            {c?.questions.r2 ?? 32} learned questions and timing, on the opening and close.
          </Box>
          <Box tone="blind" title="Opening reading">
            {c?.questions.opening ?? 12} quick ratings of the first ~170 words.
          </Box>
          <Box tone="blind" title="Head-to-head judge">Ranks the promo against the same product's earlier promos.</Box>
        </div>
      </div>
      <Down label="answers only; code takes over" />
      <div className="grid gap-2 lg:grid-cols-3">
        <Box tone="code" title="Copy score">
          Full and second readings → ridge; opening reading and {traits} counted traits (no AI) → random forest. Each part becomes a rank; the ranks are added
          ({c ? `${c.inputs.full} + ${c.inputs.second} + ${c.inputs.opening} + ${traits}` : "four parts of"} inputs).
        </Box>
        <Box tone="code" title="Product average">
          How the product&apos;s past promos sold, shrunk toward the overall average (k = {c?.productK ?? 3}). Fewer than {c?.copyOnlyBelow ?? 3} past promos: copy score only.
        </Box>
        <Box tone="code" title="Head-to-head">Product average adjusted by where the judge ranked the promo in its group.</Box>
      </div>
      <Down />
      <Box tone="code" title={`Final score = ${times(w.a)}copy + ${times(w.productAverage)}product average + ${times(w.ph)}head-to-head`}>
        Weights from the production model ({c?.version ?? "v1"}). The AI never outputs the score.
      </Box>
      <Down />
      <div className="grid gap-2 sm:grid-cols-3">
        <Box tone="code" title="Percentile">Within front-end or within back-end.</Box>
        <Box tone="code" title="Band">Low, middle or high (thirds).</Box>
        <Box tone="code" title="Letter grade">A+ … D, always agreeing with the band. Frozen before mailing.</Box>
      </div>
      <Down label="after mailing" />
      <div className="grid gap-2 sm:grid-cols-3">
        <Box tone="result" title="Same-list pull">First 30 days on each list, compared with other promos on the same lists (shrinkage model).</Box>
        <Box tone="result" title="Compared with the prediction">Only predictions frozen before mailing count.</Box>
        <Box tone="result" title="Tracking and the Brain">Monthly report, rules, Brain notes. One way only: results never reach the readers.</Box>
      </div>
    </figure>
  );
}

function CellText({ cell }: { cell: Cell | undefined }) {
  if (!cell) return <span className="text-muted">—</span>;
  return (
    <span className="tabular-nums">
      <span className="font-semibold">{signed(cell.all)}</span>
      {cell.fe === null && cell.be === null ? null : (
        <span className="text-xs text-muted">
          {" "}
          (FE {signed(cell.fe)}, BE {signed(cell.be)})
        </span>
      )}
    </span>
  );
}

export async function ModelOverview({ live }: { live: LiveTracking }) {
  const { versions, composition: c, productionId } = await loadOverview();
  const th = "whitespace-nowrap px-3 py-2 text-left text-xs font-semibold text-muted";
  return (
    <details open className="group rounded-xl border border-line bg-white">
      <summary className="cursor-pointer list-none px-4 py-3 text-sm font-semibold text-ink">
        How the model works <span className="font-normal text-muted">· latest results · what it is made of</span>
      </summary>
      <div className="space-y-5 border-t border-line p-4">
        <Diagram c={c} />

        <section className="min-w-0 space-y-2">
          <h3 className="text-sm font-semibold text-ink">Latest results: the five-period test</h3>
          <p className="text-xs text-muted">
            For each of five dates (Jan 2025 to Apr 2026) the model is fitted on promos launched before the date and scores the ones after it; the number
            is the average over the five. Spearman correlation with the actual result rank.
          </p>
          <TableScroll>
            <table className="w-full min-w-[40rem] border-collapse text-sm">
              <thead className="border-b border-line bg-canvas">
                <tr>
                  <th scope="col" className={th}>Version</th>
                  {VALIDATION_PARTS.map((p) => (
                    <th key={p} scope="col" className={th}>{PART_LABEL[p]}</th>
                  ))}
                  <th scope="col" className={th}>n</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {versions.map((v) => (
                  <tr key={v.id}>
                    <td className="whitespace-nowrap px-3 py-2 align-top">
                      <span className="font-medium">{v.id}</span>{" "}
                      <span className="text-xs text-muted">{v.id === productionId ? "production" : v.status}</span>
                    </td>
                    {VALIDATION_PARTS.map((p) => (
                      <td key={p} className="whitespace-nowrap px-3 py-2 align-top">
                        <CellText cell={v.validation?.parts[p]} />
                      </td>
                    ))}
                    <td className="px-3 py-2 align-top tabular-nums">{v.validation?.n ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
          <details className="text-xs text-muted">
            <summary className="cursor-pointer">Where these numbers come from</summary>
            <ul className="mt-1 space-y-0.5">
            {versions.map((v) => (
              <li key={v.id}>
                {v.id}:{" "}
                {v.validation
                  ? `numbers from ${v.validation.source}${v.validation.filledFrom && v.validation.filledFrom !== v.validation.source ? `; missing parts from ${v.validation.filledFrom}` : ""}.`
                  : "no five-period numbers recorded yet."}
              </li>
            ))}
            </ul>
          </details>
          <p className="rounded-md bg-canvas px-3 py-2 text-xs text-ink">
            <strong>What +0.62 means:</strong> rank the promos by predicted score and by how they actually sold; the two orders mostly agree. 0 would be a coin
            toss and +1 a perfect match: at +0.62, the model picks the better seller of two promos about 7 times in 10.
          </p>
        </section>

        <section className="grid min-w-0 gap-4 lg:grid-cols-2">
          <div className="min-w-0 space-y-1">
            <h3 className="text-sm font-semibold text-ink">Live so far: promos scored before mailing</h3>
            {live && live.status === "ok" && typeof live.r === "number" ? (
              <p className="text-sm">
                <span className="text-2xl font-semibold tabular-nums">{signed(live.r)}</span>{" "}
                <span className="text-muted">
                  (95% range {signed(live.low)} to {signed(live.high)}), n = {live.n}
                </span>
              </p>
            ) : (
              <p className="text-sm">
                <span className="font-semibold">Not enough yet</span> <span className="text-muted">· n = {live?.n ?? 0} of {live?.minimum ?? 30} measured</span>
              </p>
            )}
            <p className="text-xs text-muted">
              Predictions frozen before mailing compared with the 30-day result (the latest 50). Below {live?.minimum ?? 30} measured promos the number says
              nothing yet. These promos are a fresh holdout: the model never saw them.
            </p>
          </div>
          <div className="min-w-0 space-y-1">
            <h3 className="text-sm font-semibold text-ink">What it is made of{c ? ` (${c.version})` : ""}</h3>
            {c ? (
              <TableScroll>
                <table className="w-full border-collapse text-sm">
                  <thead className="border-b border-line bg-canvas">
                    <tr>
                      <th scope="col" className={th}>Part</th>
                      <th scope="col" className={`${th} text-right`}>Weight</th>
                      <th scope="col" className={`${th} text-right`}>Inputs</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {[
                      ["Full reading (ridge)", c.weights.a, `${c.inputs.full} answers`],
                      ["Second reading (ridge)", c.weights.b, `${c.inputs.second} answers`],
                      ["Opening reading (forest)", c.weights.c, `${c.inputs.opening} answers`],
                      ["Counted traits (forest)", c.weights.d, `${c.inputs.traits} traits`],
                      ["Product average", c.weights.productAverage, `past results of ${c.inputs.products} products`],
                      ["Head-to-head", c.weights.ph, "product average + judge's rank"],
                    ].map(([label, weight, inputs]) => (
                      <tr key={label as string}>
                        <td className="px-3 py-1.5">{label}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums">{weight}</td>
                        <td className="px-3 py-1.5 text-right text-muted">{inputs}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableScroll>
            ) : (
              <p className="text-sm text-muted">The model file could not be read.</p>
            )}
            <p className="text-xs text-muted">The four copy parts are added as ranks (the copy score); the final score adds the other two at their weights.</p>
          </div>
        </section>
      </div>
    </details>
  );
}
