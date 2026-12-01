import Link from "next/link";
import { Flash } from "@/components/ui";
import { LIST_CATEGORY_LABELS, type ListCategory } from "../../../../../../../../modules/ispy/index";
import { ispyDb } from "@/features/ispy/db";
import { BulkBar } from "@/features/publications/bulk-bar";
import { RecordList } from "@/features/publications/ui";

export const metadata = { title: "iSpy · Lists" };

/** Rows shown at once: search to narrow it down. */
const LIMIT = 300;
const FORM = "merge-list";

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/**
 * iSpy → Lists: every live mailing list, with its publication, publisher and mail. Tick two or more and "Merge N…" to
 * fold duplicates into the one kept (features/publications/merge-records.ts, kind "list"). Lists are added, moved and
 * edited on Publications → Manage.
 */
export default async function IspyListsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const q = one(params.q).trim().slice(0, 200);
  const publisher = one(params.publisher);
  const data = await ispyDb(async (tx) => {
    const publishers = await tx.ispyPublisher.findMany({ where: { deletedAt: null, lists: { some: { deletedAt: null } } }, orderBy: { name: "asc" }, select: { id: true, name: true } });
    const where = {
      deletedAt: null,
      ...(publishers.some((p) => p.id === publisher) ? { publisherId: publisher } : {}),
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: "insensitive" as const } },
              { synonyms: { has: q } },
              { editorialPubCode: { equals: q.toUpperCase() } },
              { publication: { name: { contains: q, mode: "insensitive" as const } } },
              { publisher: { name: { contains: q, mode: "insensitive" as const } } },
            ],
          }
        : {}),
    };
    const [total, lists] = await Promise.all([
      tx.ispyList.count({ where }),
      tx.ispyList.findMany({
        where,
        orderBy: [{ publisher: { name: "asc" } }, { name: "asc" }],
        take: LIMIT,
        select: { id: true, name: true, synonyms: true, category: true, kind: true, isIgnored: true, editorialPubCode: true, publisher: { select: { name: true } }, publication: { select: { name: true } } },
      }),
    ]);
    const ids = lists.map((l) => l.id);
    const [emails, inboxes] = ids.length
      ? await Promise.all([
          tx.ispyEmail.groupBy({ by: ["listId"], where: { listId: { in: ids } }, _count: { _all: true } }),
          tx.ispyInbox.groupBy({ by: ["listId"], where: { listId: { in: ids }, status: { not: "RETIRED" } }, _count: { _all: true } }),
        ])
      : [[], []];
    return { publishers, total, lists, emails: new Map(emails.map((e) => [e.listId!, e._count._all])), inboxes: new Map(inboxes.map((e) => [e.listId!, e._count._all])) };
  });
  const qs = new URLSearchParams();
  if (q) qs.set("q", q);
  if (publisher) qs.set("publisher", publisher);
  const back = qs.toString() ? `/ispy/lists?${qs.toString()}` : "/ispy/lists";
  return (
    <div>
      <Flash error={one(params.error) || undefined} notice={one(params.notice) || undefined} />
      <p className="mb-3 max-w-3xl text-sm text-muted">
        Every mailing list iSpy reads. Tick two or more copies of the same list and click <strong>Merge</strong> to keep one: the others&apos; mail, inboxes, routing rules and promo sightings move into it. Add, move and edit lists on{" "}
        <Link href="/publications/manage" className="font-semibold text-accent hover:underline">Publications → Manage</Link>.
      </p>
      <form action="/ispy/lists" className="flex flex-col gap-2 rounded-t-xl border border-line bg-white p-3 md:flex-row md:items-center">
        <input name="q" defaultValue={q} placeholder="Search lists, publications, publishers, pub codes…" aria-label="Search lists" className="pc-control min-w-0 flex-1" />
        <select name="publisher" defaultValue={publisher} aria-label="Publisher" className="pc-control w-full md:w-auto">
          <option value="">All publishers</option>
          {data.publishers.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
        <button type="submit" className="inline-flex min-h-11 items-center justify-center rounded-md bg-accent px-4 text-sm font-semibold text-white hover:opacity-90">Apply</button>
        <span className="text-sm text-muted">{data.total > data.lists.length ? `${data.lists.length} of ${data.total} lists: search to narrow it down` : `${data.total} lists`}</span>
      </form>
      <BulkBar form={FORM} one="list" many="lists" merge={{ kind: "list", back }} />
      <RecordList
        label="Lists"
        select={FORM}
        empty="No lists match. Try a shorter search or clear the filters."
        headers={[{ title: "List" }, { title: "Publication" }, { title: "Publisher" }, { title: "Kind · type" }, { title: "Inboxes", right: true }, { title: "Emails", right: true }]}
        items={data.lists.map((l) => {
          const emails = data.emails.get(l.id) ?? 0;
          return {
            id: l.id,
            href: `/ispy/mail?list=${l.id}`,
            title: l.name,
            sub: [l.synonyms.length ? `also ${l.synonyms.join(", ")}` : null, l.editorialPubCode, l.isIgnored ? "ignored" : null].filter(Boolean).join(" · "),
            cells: [
              l.publication?.name ?? <span className="text-muted">—</span>,
              l.publisher.name,
              `${l.kind === "DEDICATED" ? "Dedicated" : "Editorial"} · ${LIST_CATEGORY_LABELS[l.category as ListCategory] ?? l.category}`,
              data.inboxes.get(l.id) ?? 0,
              emails.toLocaleString("en-US"),
            ],
            meta: [l.publication?.name ?? "no publication", l.publisher.name, `${emails.toLocaleString("en-US")} emails`],
          };
        })}
      />
    </div>
  );
}
