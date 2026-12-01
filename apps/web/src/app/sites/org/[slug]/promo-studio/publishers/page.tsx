import { Badge } from "@pubcommand/ui";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Denied } from "@/components/ui";
import { promoPage } from "@/features/promos/guard";
import { InsightsNav } from "@/features/promos/insights-view";
import { loadStandardRecords, type StandardRecord } from "@/features/promos/standard-records";
import { CONSOLE_ORG_SLUG } from "@/lib/console-workspace";

/**
 * Publishers & gurus: the standard records (the Publications registry) this organization may see, with its promo
 * count for each. Read-only: names are edited only in Console → Publications.
 */
export default async function PublishersPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ show?: string }>;
}) {
  const { slug } = await params;
  const query = await searchParams;
  const access = await promoPage(slug);
  if ("denied" in access) return access.denied === "notfound" ? notFound() : <Denied title={access.denied} />;
  const { ctx } = access;
  const inConsole = ctx.resolved.slug === CONSOLE_ORG_SLUG;
  const limitedTo = "membershipBrandId" in ctx.subject && ctx.subject.membershipBrandId ? [ctx.subject.membershipBrandId] : null;
  const records = await loadStandardRecords(inConsole ? null : ctx.resolved.id, { brandIds: limitedTo });
  const showAll = query.show === "all";
  const pick = (list: StandardRecord[]) => (showAll ? list : list.filter((r) => r.promoCount > 0));
  const publishers = pick(records.publishers);
  const gurus = pick(records.gurus);
  const hidden = records.publishers.length + records.gurus.length - publishers.length - gurus.length;
  // The Promo Directory's registry filters (pid / guru); an organization sees its own promos only ("org=ours").
  const directory = (key: "pid" | "guru", id: string) => `/promo-studio?${key}=${id}${inConsole ? "" : "&org=ours"}`;

  return (
    <div className="space-y-5">
      <InsightsNav active="publishers" />
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Publishers &amp; gurus</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted">
          The publishers and gurus your promos are linked to. Open one to see its promos.{" "}
          {inConsole ? (
            <>
              Edit names in{" "}
              <Link href="/publications" className="text-accent hover:underline">
                Publications
              </Link>
              .
            </>
          ) : (
            "Names are kept in one place: ask your platform admin to change them in Publications."
          )}
        </p>
      </header>
      {showAll || hidden > 0 ? (
        <p className="text-sm">
          {showAll ? (
            <Link href="/promo-studio/publishers" className="text-accent hover:underline">Show only those with promos</Link>
          ) : (
            <Link href="/promo-studio/publishers?show=all" className="text-accent hover:underline">Show all ({hidden} more with no promos yet)</Link>
          )}
        </p>
      ) : null}
      <div className="grid gap-5 lg:grid-cols-2">
        <RecordList title="Publishers" empty="No promos are linked to a publisher yet." records={publishers} href={(id) => directory("pid", id)} />
        <RecordList title="Gurus" empty="No promos are linked to a guru yet." records={gurus} href={(id) => directory("guru", id)} />
      </div>
    </div>
  );
}

function RecordList({ title, empty, records, href }: { title: string; empty: string; records: StandardRecord[]; href: (id: string) => string }) {
  return (
    <section className="rounded-xl border border-line bg-white">
      <h2 className="border-b border-line px-4 py-3 font-semibold">
        {title} <span className="text-sm font-normal text-muted">({records.length})</span>
      </h2>
      {records.length ? (
        <ul className="divide-y divide-line">
          {records.map((r) => (
            <li key={r.id}>
              <Link href={href(r.id)} className="flex min-h-11 items-center justify-between gap-3 px-4 py-2 hover:bg-canvas">
                <span className="min-w-0">
                  <span className="pc-break block text-sm font-medium text-accent">{r.name}</span>
                  {r.publisherName ? <span className="pc-break block text-xs text-muted">{r.publisherName}</span> : null}
                </span>
                <Badge>{r.promoCount} promo{r.promoCount === 1 ? "" : "s"}</Badge>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-4 py-3 text-sm text-muted">{empty}</p>
      )}
    </section>
  );
}
