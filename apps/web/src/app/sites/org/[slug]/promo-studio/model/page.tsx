import { notFound } from "next/navigation";
import { Denied } from "@/components/ui";
import { heldRules, loadOrgModel, MIN_MEASURED } from "@/features/promo-model/org-model";
import { promoPage } from "@/features/promos/guard";

export const dynamic = "force-dynamic";

const BAND_LABEL = { low: "Low", middle: "Middle", high: "High" } as const;

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="min-w-0 rounded-xl border border-line bg-white p-4">
      <h2 className="mb-2 text-sm font-semibold text-ink">{title}</h2>
      {children}
    </section>
  );
}

/**
 * Promos → Promo Model: read-only. What the model predicts and how it was tested, the rules that held, and this
 * organization's own tracking (counts and result ranks only, never revenue or orders).
 */
export default async function PromoModelPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const access = await promoPage(slug);
  if ("denied" in access) {
    if (access.denied === "notfound") notFound();
    return <Denied title={access.denied} />;
  }
  const { ctx } = access;
  const summary = await loadOrgModel(ctx.resolved.id);
  const groups = heldRules();
  const maxBand = Math.max(0.01, ...summary.bands.map((band) => band.avgPullRank ?? 0));

  return (
    <div className="min-w-0 space-y-4">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Promo Model</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted">
          How the Promo Analyzer predicts whether a promo will sell, how well that has worked, and how its predictions are doing for{" "}
          {ctx.resolved.name}.
        </p>
      </header>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="What it predicts">
          <div className="space-y-2 text-sm">
            <p>
              The Promo Model predicts how well a promo will sell against other promos sent to the same lists, as <strong>Low</strong>,{" "}
              <strong>Middle</strong> or <strong>High</strong>. Front-end and back-end promos are ranked separately.
            </p>
            <p>
              It is scored <strong>blind</strong>: AI readers answer fixed questions about the copy and never see sales, results or codes. Code
              turns their answers into a score and adds the product&apos;s past average and a comparison with that product&apos;s earlier promos.
            </p>
          </div>
        </Card>
        <Card title="How well it has worked">
          <div className="space-y-2 text-sm">
            <p>
              <span className="text-2xl font-semibold tabular-nums tracking-tight">+0.62</span>{" "}
              <span className="text-muted">rank match with real results, on 158 promos it had never seen.</span>
            </p>
            <p className="text-muted">
              Caveat: that test used one publisher group&apos;s promos (85% of them), and several versions were tried on the same promos, so expect a
              little less in real use. The product&apos;s past average alone scored +0.48.
            </p>
            <p className="text-muted">
              Only predictions made <strong className="text-ink">before a promo mails</strong> count. A promo scored after it mailed is a backtest: shown, but never used to judge the model.
            </p>
          </div>
        </Card>
      </div>

      <Card title={`Your tracking, ${ctx.resolved.name}`}>
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          {[
            ["Predicted before mailing", summary.preMail],
            ["Backtests (scored after mailing)", summary.backtests],
            ["Promos with 30-day results", summary.withResults],
            ["Judged predictions", summary.judged],
          ].map(([label, value]) => (
            <div key={label} className="rounded-lg bg-canvas px-3 py-2">
              <dt className="text-xs text-muted">{label}</dt>
              <dd className="text-xl font-semibold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
        <h3 className="mt-4 text-sm font-semibold">Average result rank by predicted band</h3>
        {summary.enough ? (
          <>
            <div className="mt-2 flex h-36 max-w-md items-end gap-3">
              {summary.bands.map((band) => (
                <div key={band.band} className="flex flex-1 flex-col items-center justify-end gap-1">
                  <span className="text-sm font-semibold tabular-nums">{band.avgPullRank === null ? "—" : band.avgPullRank.toFixed(2)}</span>
                  <div className="w-full rounded-t-md bg-[#c7d2fe]" style={{ height: `${Math.round(((band.avgPullRank ?? 0) / maxBand) * 96)}px` }} />
                  <span className="text-xs text-muted">
                    {BAND_LABEL[band.band]} ({band.n})
                  </span>
                </div>
              ))}
            </div>
            <p className="mt-2 text-xs text-muted">High should sit clearly above Low. Result rank runs from 0 (worst) to 1 (best) against promos sent to the same lists.</p>
          </>
        ) : (
          <p className="mt-1 text-sm text-muted">
            <span className="font-semibold text-ink">Not enough yet.</span> {summary.judged} of {MIN_MEASURED} promos predicted before mailing have their 30-day
            results. The first fair numbers come at {MIN_MEASURED}.
          </p>
        )}
      </Card>

      <Card title="What held up">
        <p className="mb-3 text-sm text-muted">Advice that matched real results when the model was tested. Use it when you write; it is never shown to the AI readers.</p>
        <div className="space-y-4">
          {groups.map((group) => (
            <div key={group.group}>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">{group.label}</h3>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-sm">
                {group.rules.map((rule) => (
                  <li key={rule.id}>{rule.title}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
