import Link from "next/link";
import { notFound } from "next/navigation";
import { EMAIL_TYPE_LABELS, INBOX_LEVEL_LABELS, describeConditions, parseConditions, type InboxLevel, type IspyEmailType } from "../../../../../../../../../modules/ispy/index";
import { SOURCE_LABELS, sourceOf } from "@/features/ispy/console-source";
import { ago, card, Pill, typeTone } from "@/features/ispy/console-ui";
import { ispyDb } from "@/features/ispy/db";
import { ispyEmailDocument, ispyEmailHtml } from "@/features/ispy/email-view";
import { currentRequest } from "@/lib/request";
import { Flash } from "@/components/ui";
import { FixTypeForm } from "@/features/ispy/console-forms";
import { SendResultsCard } from "@/features/mailings/results-card";
import { sendsForEmail } from "@/features/mailings/send";

export const metadata = { title: "iSpy · Email" };

/** Staff only: one email with its full source and path (provider, inboxes, rule, raw provider data, headers). */
export default async function ConsoleEmailPage({ params, searchParams }: { params: Promise<{ emailId: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { emailId } = await params;
  const query = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(emailId)) notFound();
  const e = await ispyDb((tx) =>
    tx.ispyEmail.findUnique({
      where: { id: emailId },
      include: {
        receivedInbox: { select: { id: true, address: true, level: true, provider: true } },
        inbox: { select: { id: true, address: true, level: true } },
        list: { select: { id: true, name: true } },
        copy: { select: { id: true, sendCount: true, emailType: true, typeOverridden: true, typeLearned: true } },
        promo: { select: { id: true, headline: true } },
      },
    }),
  );
  if (!e) notFound();
  const [rule, publisher, publication] = await ispyDb((tx) =>
    Promise.all([
      e.routedByRuleId ? tx.ispyRoutingRule.findUnique({ where: { id: e.routedByRuleId }, select: { priority: true, conditions: true, action: true } }) : null,
      e.publisherId ? tx.ispyPublisher.findUnique({ where: { id: e.publisherId }, select: { name: true } }) : null,
      e.publicationId ? tx.ispyPublication.findUnique({ where: { id: e.publicationId }, select: { name: true } }) : null,
    ]),
  );
  const { origin } = await currentRequest();
  const sends = await sendsForEmail(e.id, "all");
  const view = query.view === "raw" || query.view === "headers" || query.view === "text" ? query.view : e.htmlBody ? "email" : "text";
  const rendered = view === "email" && e.htmlBody ? ispyEmailHtml(e.htmlBody, origin) : null;
  const source = sourceOf(e);
  const tab = (v: string, labelText: string) => (
    <Link href={`/ispy/mail/${e.id}?view=${v}`} className={`-mb-px inline-flex min-h-11 items-center border-b-[3px] px-3 text-sm font-bold ${view === v ? "border-accent text-ink" : "border-transparent text-muted hover:text-ink"}`}>
      {labelText}
    </Link>
  );
  return (
    <div className="flex flex-col gap-4">
      <Link href={e.receivedInboxId ? `/ispy/mail?inbox=${e.receivedInboxId}` : "/ispy/mail"} className="text-sm underline">
        ← Mail log
      </Link>
      <Flash error={query.error} notice={query.notice} />
      <header className={`${card} p-4`}>
        <div className="flex flex-wrap items-center gap-2">
          <Pill tone={source === "MACHINEMAIL" ? "ok" : source === "GMAIL" ? "blue" : source === "IMPORT" ? "purple" : "muted"}>{SOURCE_LABELS[source]}</Pill>
          <Pill tone={typeTone(e.emailType)}>{EMAIL_TYPE_LABELS[e.emailType as IspyEmailType] ?? e.emailType}</Pill>
          <Pill>{e.routeStatus.toLowerCase()}</Pill>
          {e.sendKind === "AFFILIATE" ? <Pill tone="purple">affiliate</Pill> : null}
        </div>
        <h2 className="pc-break mt-2 text-xl font-semibold">“{e.subject}”</h2>
        <p className="pc-break mt-1 text-sm text-muted">
          {e.fromName ? `${e.fromName} ` : ""}&lt;{e.fromAddress}&gt; · received {e.receivedAt.toISOString().slice(0, 16).replace("T", " ")} · stored {ago(e.createdAt)}
        </p>
      </header>
      <div className="flex flex-wrap items-start gap-4">
        <section className={`${card} min-w-0 flex-[999_1_560px] overflow-hidden`}>
          <nav aria-label="View" className="flex flex-wrap gap-1 border-b border-line px-2">
            {e.htmlBody ? tab("email", "Email") : null}
            {tab("text", "Text")}
            {tab("headers", "Headers")}
            {tab("raw", "Provider data")}
          </nav>
          {rendered ? (
            <div className="bg-[#fafbfc] p-3">
              <iframe title="Email" sandbox="allow-popups allow-popups-to-escape-sandbox" referrerPolicy="no-referrer" srcDoc={ispyEmailDocument(rendered.html, origin)} className="h-[70vh] w-full rounded-md border border-line bg-white" />
            </div>
          ) : null}
          {view === "text" ? <pre className="pc-break max-h-[70vh] overflow-auto whitespace-pre-wrap p-4 font-sans text-sm">{e.textBody}</pre> : null}
          {view === "headers" ? <pre className="max-h-[70vh] overflow-auto bg-ink p-4 text-xs leading-relaxed text-[#e8ecf3]">{Object.entries((e.headers ?? {}) as Record<string, string>).map(([k, v]) => `${k}: ${v}`).join("\n") || "No headers stored."}</pre> : null}
          {view === "raw" ? <pre className="max-h-[70vh] overflow-auto bg-ink p-4 text-xs leading-relaxed text-[#e8ecf3]">{JSON.stringify(e.providerMeta ?? { provider: e.legacyId ? "iSpy import" : "none recorded" }, null, 2)}</pre> : null}
        </section>
        <aside className="flex min-w-0 flex-[1_1_320px] flex-col gap-4">
          <SendResultsCard sends={sends} emailId={e.id} back={`/ispy/mail/${e.id}${query.view ? `?view=${query.view}` : ""}`} canReview cardClass={`${card} p-4`} />
          {e.copy ? (
            <div className={`${card} p-4 text-sm`}>
              <h3 className="font-semibold">Fix type</h3>
              <FixTypeForm copyId={e.copy.id} emailId={e.id} type={e.copy.emailType} overridden={e.copy.typeOverridden} learned={e.copy.typeLearned} back={`/ispy/mail/${e.id}${query.view ? `?view=${query.view}` : ""}`} />
            </div>
          ) : null}
          <div className={`${card} p-4 text-sm`}>
            <h3 className="font-semibold">Path</h3>
            <ol className="mt-2 list-decimal space-y-1 pl-5">
              <li className="pc-break">
                Source: <strong>{SOURCE_LABELS[source]}</strong>
                {e.providerMessageId ? <> · message <code className="text-xs">{e.providerMessageId}</code></> : null}
                {e.legacyId ? <> · iSpy id <code className="text-xs">{e.legacyId}</code></> : null}
              </li>
              {e.receivedInbox ? (
                <li className="pc-break">
                  Arrived at <Link href={`/ispy/mail?inbox=${e.receivedInbox.id}`} className="underline"><code className="text-xs">{e.receivedInbox.address}</code></Link> ({INBOX_LEVEL_LABELS[e.receivedInbox.level as InboxLevel] ?? e.receivedInbox.level})
                </li>
              ) : null}
              {rule ? (
                <li className="pc-break">
                  Rule #{rule.priority} ({rule.action.toLowerCase()}): {describeConditions(parseConditions(rule.conditions))}
                </li>
              ) : null}
              <li className="pc-break">{e.routeReason ?? "No routing reason recorded."}</li>
              {e.inbox && e.inbox.id !== e.receivedInbox?.id ? (
                <li className="pc-break">
                  Moved to <Link href={`/ispy/mail?inbox=${e.inbox.id}`} className="underline"><code className="text-xs">{e.inbox.address}</code></Link>
                </li>
              ) : null}
              <li>
                {publisher ? <>Publisher <strong>{publisher.name}</strong></> : "No publisher"}
                {publication ? <> · publication <strong>{publication.name}</strong></> : null}
                {e.list ? <> · list <Link href={`/ispy/mail?list=${e.list.id}`} className="underline">{e.list.name}</Link></> : null}
              </li>
            </ol>
          </div>
          <div className={`${card} p-4 text-sm`}>
            <h3 className="font-semibold">Matching</h3>
            <p className="mt-1">
              Copy: {e.copy ? <>{e.copyMatch ?? "matched"} · {e.copy.sendCount} send(s)</> : "none"}
              <br />
              Promo scan: {e.promoScanStatus.toLowerCase()}
              {e.promo ? <> · {e.promo.headline ?? "promo"}</> : null}
              {e.promoScanError ? <span className="block text-[#912018]">{e.promoScanError}</span> : null}
              <br />
              Raw message: {e.rawKey ? "kept in the bucket" : "not stored"} · {Math.round(e.rawSize / 1024)} KB
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
