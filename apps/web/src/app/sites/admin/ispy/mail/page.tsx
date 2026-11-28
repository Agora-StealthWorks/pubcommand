import Link from "next/link";
import type { Prisma } from "@pubcommand/db";
import { Flash } from "@/components/ui";
import { EMAIL_TYPE_LABELS, INBOX_LEVEL_LABELS, isOneOf, type InboxLevel, type IspyEmailType } from "../../../../../../../../modules/ispy/index";
import { SOURCE_LABELS, sourceOf, sourceWhere, type SourceKey } from "@/features/ispy/console-source";
import { ago, card, EmptyRow, Pager, Pill, queryString, SortTh, statusTone, td, th, typeTone } from "@/features/ispy/console-ui";
import { ispyDb } from "@/features/ispy/db";

export const metadata = { title: "iSpy · Mail log" };

const SOURCES = ["IMPORT", "GMAIL", "MACHINEMAIL", "INBOUND"] as const;
const STATUSES = ["ROUTED", "UNSORTED", "CANDIDATE", "IGNORED"] as const;
const SORTS: Record<string, (dir: "asc" | "desc") => Prisma.IspyEmailOrderByWithRelationInput> = {
  received: (dir) => ({ receivedAt: dir }),
  stored: (dir) => ({ createdAt: dir }),
  subject: (dir) => ({ subject: dir }),
  from: (dir) => ({ fromAddress: dir }),
  status: (dir) => ({ routeStatus: dir }),
  type: (dir) => ({ emailType: dir }),
};

/**
 * Staff only: every email as it came in, with its source (iSpy import, legacy Gmail,
 * MachineMail, the inbound endpoint), the inbox it reached, where it was moved and why.
 * Filter by inbox, publication, list or publisher to quick-view how mail is arriving.
 */
export default async function MailLogPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const query = await searchParams;
  const uuid = (v: string | undefined) => (v && /^[0-9a-f-]{36}$/i.test(v) ? v : null);
  const inboxId = uuid(query.inbox);
  const publicationId = uuid(query.publication);
  const listId = uuid(query.list);
  const publisherId = uuid(query.publisher);
  const source = isOneOf(SOURCES, query.source) ? (query.source as SourceKey) : null;
  const status = isOneOf(STATUSES, query.status) ? query.status : null;
  const q = (query.q ?? "").trim().slice(0, 200);
  const sort = query.sort && SORTS[query.sort] ? query.sort : "received";
  const dir = query.sort ? (query.dir === "asc" ? "asc" : "desc") : "desc";
  const page = Math.max(1, Number(query.page) || 1);
  const where: Prisma.IspyEmailWhereInput = {
    AND: [
      inboxId ? { OR: [{ receivedInboxId: inboxId }, { inboxId }] } : {},
      publicationId ? { OR: [{ publicationId }, { receivedInbox: { publicationId } }] } : {},
      listId ? { OR: [{ listId }, { receivedInbox: { listId } }] } : {},
      publisherId ? { OR: [{ publisherId }, { receivedInbox: { publisherId } }] } : {},
      source ? (sourceWhere(source) as Prisma.IspyEmailWhereInput) : {},
      status ? { routeStatus: status } : {},
      q ? { OR: [{ subject: { contains: q, mode: "insensitive" } }, { fromAddress: { contains: q, mode: "insensitive" } }] } : {},
    ],
  };
  const data = await ispyDb(async (tx) => {
    const [total, rows, bySource, scope] = await Promise.all([
      tx.ispyEmail.count({ where }),
      tx.ispyEmail.findMany({
        where,
        orderBy: [SORTS[sort]!(dir), { id: "asc" }],
        skip: (page - 1) * 50,
        take: 50,
        select: {
          id: true, receivedAt: true, createdAt: true, subject: true, fromName: true, fromAddress: true, routeStatus: true, emailType: true, sendKind: true, legacyId: true, providerMeta: true, inboxId: true, receivedInboxId: true,
          receivedInbox: { select: { address: true, level: true, provider: true } },
          inbox: { select: { address: true } },
          list: { select: { name: true } },
        },
      }),
      Promise.all(SOURCES.map((s) => tx.ispyEmail.count({ where: { AND: [where, sourceWhere(s) as Prisma.IspyEmailWhereInput] } }))),
      Promise.all([
        inboxId ? tx.ispyInbox.findUnique({ where: { id: inboxId }, select: { address: true, level: true, provider: true, status: true, lastMessageAt: true, lastSyncAt: true, lastSyncError: true } }) : null,
        publicationId ? tx.ispyPublication.findUnique({ where: { id: publicationId }, select: { name: true } }) : null,
        listId ? tx.ispyList.findUnique({ where: { id: listId }, select: { name: true } }) : null,
        publisherId ? tx.ispyPublisher.findUnique({ where: { id: publisherId }, select: { name: true } }) : null,
      ]),
    ]);
    return { total, rows, bySource, scope };
  });
  const [inbox, publication, list, publisher] = data.scope;
  const params: Record<string, string | undefined> = { inbox: inboxId ?? undefined, publication: publicationId ?? undefined, list: listId ?? undefined, publisher: publisherId ?? undefined, source: source ?? undefined, status: status ?? undefined, q: q || undefined, sort: query.sort, dir: query.dir };
  const scopeLabel = inbox ? inbox.address : list ? `List: ${list.name}` : publication ? `Publication: ${publication.name}` : publisher ? `Publisher: ${publisher.name}` : "All inboxes";
  const link = (extra: Record<string, string | undefined>) => `/ispy/mail?${queryString({ ...params, page: undefined, ...extra })}`;
  return (
    <div className="flex flex-col gap-4">
      <Flash error={query.error} notice={query.notice} />
      <div>
        <h2 className="text-lg font-semibold">Mail log · {scopeLabel}</h2>
        <p className="max-w-3xl text-sm text-muted">Every email as it came in: its source, the inbox it reached, where it was moved and why. Staff only; organizations never see where iSpy&apos;s mail comes from.</p>
      </div>

      {inbox ? (
        <section className={`${card} flex flex-wrap gap-x-6 gap-y-1 p-3 text-sm`}>
          <span>
            <span className="text-muted">Level</span> {INBOX_LEVEL_LABELS[inbox.level as InboxLevel] ?? inbox.level}
          </span>
          <span>
            <span className="text-muted">Provider</span> {inbox.provider === "GMAIL_LEGACY" ? "Gmail (legacy)" : inbox.provider === "MACHINEMAIL" ? "MachineMail" : "Inbound endpoint"}
          </span>
          <span>
            <span className="text-muted">Status</span> <Pill tone={statusTone(inbox.status)}>{inbox.status.toLowerCase()}</Pill>
          </span>
          <span>
            <span className="text-muted">Last mail</span> {ago(inbox.lastMessageAt)}
          </span>
          <span>
            <span className="text-muted">Last sync</span> {ago(inbox.lastSyncAt)}
          </span>
          {inbox.lastSyncError ? <span className="text-[#912018]">Last error: {inbox.lastSyncError}</span> : null}
        </section>
      ) : null}

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted">Source:</span>
        <Link href={link({ source: undefined })} className={`rounded-full px-3 py-1 font-semibold ${!source ? "bg-accent text-white" : "border border-line bg-white"}`}>
          All {data.bySource.reduce((a, b) => a + b, 0)}
        </Link>
        {SOURCES.map((s, i) => (
          <Link key={s} href={link({ source: s })} className={`rounded-full px-3 py-1 font-semibold ${source === s ? "bg-accent text-white" : "border border-line bg-white"}`}>
            {SOURCE_LABELS[s]} {data.bySource[i]}
          </Link>
        ))}
      </div>

      <form action="/ispy/mail" className="pc-form-row">
        {Object.entries(params)
          .filter(([k, v]) => v && k !== "q" && k !== "status")
          .map(([k, v]) => (
            <input key={k} type="hidden" name={k} value={v} />
          ))}
        <input name="q" defaultValue={q} placeholder="Subject or sender" aria-label="Search" className="pc-control" />
        <select name="status" defaultValue={status ?? ""} aria-label="Routing status" className="pc-control">
          <option value="">Any status</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {s.toLowerCase()}
            </option>
          ))}
        </select>
        <button type="submit" className="inline-flex min-h-9 items-center rounded-md border border-line bg-white px-3 text-sm font-semibold hover:bg-canvas">
          Filter
        </button>
        {inboxId || publicationId || listId || publisherId ? (
          <Link href="/ispy/mail" className="text-sm underline">
            All inboxes
          </Link>
        ) : null}
      </form>

      <section className={`${card} overflow-hidden`}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1040px] border-collapse">
            <thead className="bg-[#fafbfc]">
              <tr>
                <SortTh base="/ispy/mail" params={params} sortKey="received">Received</SortTh>
                <th scope="col" className={th}>Source</th>
                <th scope="col" className={th}>Arrived at</th>
                <th scope="col" className={th}>Now in</th>
                <SortTh base="/ispy/mail" params={params} sortKey="status">Routing</SortTh>
                <SortTh base="/ispy/mail" params={params} sortKey="type">Type</SortTh>
                <SortTh base="/ispy/mail" params={params} sortKey="from">From</SortTh>
                <SortTh base="/ispy/mail" params={params} sortKey="subject">Subject</SortTh>
              </tr>
            </thead>
            <tbody>
              {data.rows.length === 0 ? <EmptyRow cols={8}>No mail here yet.</EmptyRow> : null}
              {data.rows.map((e) => {
                const src = sourceOf(e);
                return (
                  <tr key={e.id} className="border-t border-line align-top">
                    <td className={`${td} whitespace-nowrap`}>
                      {e.receivedAt.toISOString().slice(0, 16).replace("T", " ")}
                      <div className="text-xs text-muted">stored {ago(e.createdAt)}</div>
                    </td>
                    <td className={td}>
                      <Pill tone={src === "MACHINEMAIL" ? "ok" : src === "GMAIL" ? "blue" : src === "IMPORT" ? "purple" : "muted"}>{SOURCE_LABELS[src]}</Pill>
                    </td>
                    <td className={td}>
                      {e.receivedInbox ? (
                        <Link href={link({ inbox: e.receivedInboxId ?? undefined, publication: undefined, list: undefined, publisher: undefined })} className="pc-break underline">
                          <code className="text-xs">{e.receivedInbox.address}</code>
                        </Link>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </td>
                    <td className={td}>
                      {e.inbox && e.inboxId !== e.receivedInboxId ? <code className="pc-break text-xs">{e.inbox.address}</code> : <span className="text-muted">same</span>}
                      {e.list ? <div className="text-xs text-muted">{e.list.name}</div> : null}
                    </td>
                    <td className={td}>
                      <Pill tone={e.routeStatus === "ROUTED" ? "ok" : e.routeStatus === "CANDIDATE" ? "warn" : "muted"}>{e.routeStatus.toLowerCase()}</Pill>
                      {e.sendKind === "AFFILIATE" ? <div className="mt-1"><Pill tone="purple">affiliate</Pill></div> : null}
                    </td>
                    <td className={td}>
                      <Pill tone={typeTone(e.emailType)}>{EMAIL_TYPE_LABELS[e.emailType as IspyEmailType] ?? e.emailType}</Pill>
                    </td>
                    <td className={`${td} pc-break`}>{e.fromName ? `${e.fromName} ` : ""}<span className="text-xs text-muted">{e.fromAddress}</span></td>
                    <td className={`${td} pc-break`}>
                      <Link href={`/ispy/mail/${e.id}`} className="font-semibold underline">
                        {e.subject}
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
      <Pager total={data.total} page={page} params={params} base="/ispy/mail" noun="email(s)" />
    </div>
  );
}
