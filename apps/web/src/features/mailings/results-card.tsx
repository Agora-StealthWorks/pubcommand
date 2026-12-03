import Link from "next/link";
import { formatUsd } from "../reporting/format";
import { reviewMailingMatchAction } from "./actions";
import { rpm } from "./mailing-rows";
import type { Benchmark, SendDetail } from "./send";
import { pct } from "./view-options";

const button = "inline-flex min-h-9 items-center justify-center rounded-md border border-line bg-white px-3 text-sm font-semibold text-ink hover:bg-canvas";

/** "▲ 0.9 pts vs list" / "▼ …": a send's rate against its list's 30-day rate. */
function Versus({ value, base, unit }: { value: number | null; base: number | null; unit: "pts" | "x" }) {
  if (value == null || base == null || base === 0) return null;
  const up = value >= base;
  const text = unit === "pts" ? `${Math.abs((value - base) * 100).toFixed(2)} pts` : `${(value / base).toFixed(1)}×`;
  return (
    <span className={`block text-xs font-semibold ${up ? "text-[#067647]" : "text-[#912018]"}`}>
      {up ? "▲" : "▼"} {text} vs list
    </span>
  );
}

export function SendStats({ send, benchmark }: { send: Pick<SendDetail, "mailed" | "opens" | "clicks" | "revenueCents">; benchmark: Benchmark }) {
  const open = send.mailed ? send.opens / send.mailed : null;
  const click = send.mailed ? send.clicks / send.mailed : null;
  const rpmCents = send.mailed ? Math.round((send.revenueCents / send.mailed) * 1000) : null;
  const tiles: [string, string, React.ReactNode][] = [
    ["Mailed", send.mailed.toLocaleString("en-US"), null],
    ["Open rate", pct(open), <Versus key="o" value={open} base={benchmark.openRate} unit="pts" />],
    ["Click rate", pct(click, 2), <Versus key="c" value={click} base={benchmark.clickRate} unit="pts" />],
    ["Revenue", formatUsd(send.revenueCents), null],
    ["Per 1,000 mailed", rpm(send.revenueCents, send.mailed), <Versus key="r" value={rpmCents} base={benchmark.rpmCents} unit="x" />],
  ];
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {tiles.map(([label, value, versus]) => (
        <div key={label} className="min-w-0 rounded-lg border border-line bg-white px-3 py-2">
          <div className="text-xs text-muted">{label}</div>
          <div className="truncate text-base font-semibold tabular-nums">{value}</div>
          {versus}
        </div>
      ))}
    </div>
  );
}

/**
 * The "Send results" card on an iSpy email: Agora's numbers for the send this email is a copy of. Staff can confirm
 * or reject the match. Shown only when the viewer can see the send's market.
 */
export function SendResultsCard({ sends, emailId, back, canReview, canOpenReport = true, cardClass = "rounded-xl border border-line bg-white p-4" }: { sends: SendDetail[]; emailId: string; back: string; canReview: boolean; canOpenReport?: boolean; cardClass?: string }) {
  if (!sends.length) return null;
  return (
    <>
      {sends.map((send) => {
        const live = send.matches.filter((m) => m.status !== "rejected");
        const match = live.find((m) => m.emailId === emailId) ?? live[0];
        return (
          <div key={send.id} className={cardClass}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-ink">Send results (Agora)</h3>
              {match?.status === "review" ? <span className="inline-flex rounded-full bg-[#fff1c2] px-2 py-0.5 text-xs font-semibold text-[#6b4700]">possible match</span> : null}
            </div>
            <p className="mt-1 text-xs text-muted">
              {new Date(`${send.mailDate}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })} · {send.listCode} {send.listName} · {send.sender}
              {send.campaignType ? ` · ${send.campaignType}` : ""}
            </p>
            <div className="mt-3">
              <SendStats send={send} benchmark={send.benchmark} />
            </div>
            {send.offers.length ? (
              <p className="mt-3 text-sm text-ink">
                Offer{send.offers.length > 1 ? "s" : ""}:{" "}
                {send.offers.map((o, i) => (
                  <span key={o.codeKey}>
                    {i ? ", " : ""}
                    <strong>{o.offerCode}</strong>
                    {o.revenueCents ? ` (${formatUsd(o.revenueCents)})` : ""}
                  </span>
                ))}
              </p>
            ) : null}
            <p className="mt-2 text-xs text-muted">
              {send.benchmark.sends ? `Compared with the list's ${send.benchmark.sends} other sends in the 30 days before. ` : ""}
              {match ? `Matched on ${match.method === "list" ? "list" : match.method === "publication" ? "publication" : "publisher"} and mail date, subject ${Math.round(match.score * 100)}% alike.` : ""}
            </p>
            {canOpenReport ? (
              <div className="mt-3 flex flex-wrap gap-2">
                <Link href={`/reporting/mailings/${send.id}`} className="text-sm font-semibold text-accent underline">
                  Open in Reporting → Mailings
                </Link>
              </div>
            ) : null}
            {canReview && match ? (
              <div className="mt-3 flex flex-wrap gap-2 border-t border-line pt-3">
                {match.status !== "confirmed" ? (
                  <form action={reviewMailingMatchAction}>
                    <input type="hidden" name="matchId" value={match.id} />
                    <input type="hidden" name="decision" value="confirmed" />
                    <input type="hidden" name="back" value={back} />
                    <button className={button}>Right send</button>
                  </form>
                ) : null}
                <form action={reviewMailingMatchAction}>
                  <input type="hidden" name="matchId" value={match.id} />
                  <input type="hidden" name="decision" value="rejected" />
                  <input type="hidden" name="back" value={back} />
                  <button className={button}>Wrong send</button>
                </form>
              </div>
            ) : null}
          </div>
        );
      })}
    </>
  );
}
