import Link from "next/link";
import { notFound } from "next/navigation";
import { Flash } from "@/components/ui";
import { promosForCreativeCodes } from "../reporting/promo-links";
import type { MarketKey } from "../reporting/view-options";
import { reviewMailingMatchAction } from "./actions";
import { OfferTable } from "./mailing-rows";
import { matchReviewer } from "./review-auth";
import { SendStats } from "./results-card";
import { loadSend } from "./send";

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  if (children === null || children === undefined || children === "") return null;
  return (
    <div className="grid gap-0.5 border-b border-line py-2 last:border-b-0 sm:grid-cols-[140px_minmax(0,1fr)] sm:gap-3">
      <dt className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</dt>
      <dd className="pc-break min-w-0 text-sm text-ink">{children}</dd>
    </div>
  );
}

const STATUS: Record<string, [string, string]> = {
  auto: ["matched", "bg-[#d6f5df] text-[#14532d]"],
  confirmed: ["confirmed", "bg-[#d6f5df] text-[#14532d]"],
  review: ["possible match", "bg-[#fff1c2] text-[#6b4700]"],
  rejected: ["marked wrong", "bg-[#eef0f3] text-[#3e4a5c]"],
};

/**
 * Reporting → Mailings → one send: its numbers against its list's last 30 days, its offer lines, the facts from the
 * sheet, and the copies iSpy caught. `market` is the viewer's market ("all" in the console); other sends are not found.
 */
export async function MailingSendPage({ id, market, viewerOrgId, query, showIspy = true }: { id: string; market: MarketKey; viewerOrgId: string | null; query: Record<string, string | undefined>; showIspy?: boolean }) {
  const send = await loadSend(id, market);
  if (!send) notFound();
  const canReview = Boolean(await matchReviewer());
  const links = Object.fromEntries(await promosForCreativeCodes(send.offers.map((o) => o.codeKey), { organizationId: viewerOrgId }));
  const day = new Date(`${send.mailDate}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  return (
    <div className="min-w-0">
      <Link href="/reporting/mailings" className="text-sm text-accent underline">
        ← Mailings
      </Link>
      <div className="mt-3">
        <Flash error={query.error} notice={query.notice} />
      </div>
      <header className="mb-4 rounded-xl border border-line bg-white p-4">
        <div className="flex flex-wrap items-center gap-2">
          {send.campaignType ? <span className="rounded-full bg-canvas px-2 py-0.5 text-xs font-semibold text-muted">{send.campaignType}</span> : null}
          {send.listType ? <span className="rounded-full bg-canvas px-2 py-0.5 text-xs font-semibold text-muted">{send.listType}</span> : null}
          <span className="rounded-full bg-canvas px-2 py-0.5 text-xs font-semibold text-muted">{send.market === "health" ? "Health" : "Financial"}</span>
        </div>
        <h2 className="pc-break mt-2 text-xl font-semibold tracking-tight text-ink">“{send.subject || "(no subject)"}”</h2>
        <p className="pc-break mt-1 text-sm text-muted">
          {day} · {send.listCode} {send.listName} · sent by {send.sender}
        </p>
      </header>

      <div className="flex flex-wrap items-start gap-4">
        <section className="flex min-w-0 flex-[999_1_560px] flex-col gap-4">
          <div className="rounded-xl border border-line bg-white p-4">
            <h3 className="text-sm font-semibold text-ink">Results</h3>
            <div className="mt-3">
              <SendStats send={send} benchmark={send.benchmark} />
            </div>
            <p className="mt-2 text-xs text-muted">
              {send.benchmark.sends
                ? `Arrows compare with the list's ${send.benchmark.sends} other send${send.benchmark.sends === 1 ? "" : "s"} in the 30 days before (total opens, clicks and revenue ÷ total mailed).`
                : "No other sends to this list in the 30 days before, so there is nothing to compare with yet."}
            </p>
          </div>
          <div className="rounded-xl border border-line bg-white p-4">
            <h3 className="mb-3 text-sm font-semibold text-ink">Offers in this send</h3>
            <OfferTable offers={send.offers} promoLinks={links} />
            <p className="mt-2 text-xs text-muted">Link clicks are raw clicks on that offer&apos;s links, repeat clicks and link scanners included, so they are not used in the click rate.</p>
          </div>
        </section>

        <aside className="flex min-w-0 flex-[1_1_300px] flex-col gap-4">
          {showIspy ? (
          <div className="rounded-xl border border-line bg-white p-4">
            <h3 className="text-sm font-semibold text-ink">Seen in iSpy</h3>
            {send.matches.length ? (
              <ul className="mt-2 divide-y divide-line">
                {send.matches.map((m) => {
                  const [label, tone] = STATUS[m.status] ?? STATUS.auto!;
                  return (
                    <li key={m.id} className="py-2 text-sm">
                      <Link href={`/ispy/mail/${m.emailId}`} className="pc-break font-semibold text-accent underline">
                        {m.subject || "(no subject)"}
                      </Link>
                      <span className="pc-break block text-xs text-muted">
                        {m.fromAddress} · {m.receivedAt.toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} ET
                      </span>
                      <span className="mt-1 flex flex-wrap items-center gap-2">
                        <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${tone}`}>{label}</span>
                        {canReview && m.status === "rejected" ? (
                          <form action={reviewMailingMatchAction}>
                            <input type="hidden" name="matchId" value={m.id} />
                            <input type="hidden" name="decision" value="review" />
                            <input type="hidden" name="back" value={`/reporting/mailings/${send.id}`} />
                            <button className="text-xs font-semibold text-accent underline">Put back</button>
                          </form>
                        ) : null}
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-muted">No iSpy inbox has caught this send yet. Matching runs every morning for the last 10 days.</p>
            )}
          </div>
          ) : null}
          <div className="rounded-xl border border-line bg-white p-4">
            <h3 className="text-sm font-semibold text-ink">From the mailing sheet</h3>
            <dl className="mt-1">
              <Fact label="Mailing list">{send.elistRaw}</Fact>
              <Fact label="Publication">{send.pubCode ? `${send.pubCode}${send.pubName ? ` · ${send.pubName}` : ""}` : null}</Fact>
              <Fact label="Sender">{send.sender}</Fact>
              <Fact label="Campaign type">{send.campaignType}</Fact>
              <Fact label="List type">{send.listType}</Fact>
              <Fact label="Opens">{send.opens.toLocaleString("en-US")}</Fact>
              <Fact label="Clickers">{send.clicks.toLocaleString("en-US")}</Fact>
            </dl>
            {!send.linked ? <p className="mt-2 text-sm text-muted">This list is not in Publications yet, so it is shown by its sheet code. Staff can add it (or add the code as a synonym) in Publications.</p> : null}
          </div>
        </aside>
      </div>
    </div>
  );
}
