import { Badge, Button } from "@pubcommand/ui";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Flash } from "@/components/ui";
import { TableScroll } from "@/components/table-scroll";
import { newPlatform } from "@/features/copy-tools/actions";
import { copyToolsContext } from "@/features/copy-tools/context";
import { shortDay } from "@/features/copy-tools/tabs";
import { listPlatforms, memberNames, platformIdentity, publicationNames, sectionsOf } from "@/features/copy-tools/data";

export default async function PlatformsPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const { slug } = await params;
  const query = await searchParams;
  const context = await copyToolsContext(slug);
  if (!context.ok) notFound();
  const { viewer } = context;
  const platforms = await listPlatforms(viewer);
  const rows = platforms.map((p) => ({ ...p, identity: platformIdentity(p), sections: sectionsOf(p) }));
  const [pubs, people] = await Promise.all([
    publicationNames(rows.map((r) => r.identity.publicationId)),
    memberNames(viewer, rows.flatMap((r) => [r.authorId, r.sections.copywriterUserId])),
  ]);
  const mine = rows.filter((r) => r.status === "draft");
  const sent = rows.filter((r) => r.status === "sent");

  const table = (list: typeof rows, empty: string) =>
    list.length ? (
      <TableScroll>
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr className="bg-canvas text-left text-xs font-semibold uppercase tracking-wide text-muted">
              <th className="px-3 py-2">Pub</th>
              <th className="px-3 py-2">Promo</th>
              <th className="px-3 py-2">Version</th>
              <th className="px-3 py-2">Copywriter</th>
              <th className="px-3 py-2">{list[0]?.status === "sent" ? "Sent" : "Last saved"}</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {list.map((r) => {
              const pub = r.identity.publicationId ? pubs.get(r.identity.publicationId) : undefined;
              return (
                <tr key={r.id} className="border-t border-line">
                  <td className="px-3 py-2">{pub ? <Badge>{pub.code ?? pub.name}</Badge> : "—"}</td>
                  <td className="px-3 py-2 font-medium">
                    <Link href={`/copy-tools/platforms/${r.id}`} className="text-ink hover:text-accent">
                      {r.identity.title || "Untitled platform"}
                    </Link>
                  </td>
                  <td className="px-3 py-2">{r.status === "sent" ? `v${r.versionNo}` : r.projectId ? "New version (unsent)" : <Badge tone="warn">Not sent</Badge>}</td>
                  <td className="px-3 py-2 text-muted">{(r.sections.copywriterUserId && people.get(r.sections.copywriterUserId)) || "—"}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-muted">{shortDay(r.status === "sent" ? r.sentAt : r.updatedAt)}</td>
                  <td className="px-3 py-2 text-right">
                    <Link href={`/copy-tools/platforms/${r.id}`} className="inline-flex min-h-11 items-center rounded-md border border-line bg-white px-3 text-sm font-semibold hover:bg-canvas">
                      Open
                    </Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableScroll>
    ) : (
      <p className="rounded-xl border border-line bg-white p-4 text-sm text-muted">{empty}</p>
    );

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold">Copy platforms</h2>
          <p className="text-sm text-muted">The brief that starts a promo. Sending one emails it to the team and creates the promo project in the Calendar.</p>
        </div>
        {viewer.canWrite ? (
          <form action={newPlatform}>
            <Button type="submit">+ New copy platform</Button>
          </form>
        ) : null}
      </div>
      <Flash error={query.error} notice={query.notice} />
      <section className="mb-6">
        <h3 className="mb-2 font-semibold">
          Not sent yet <span className="font-normal text-muted">({mine.length}) · only you see these</span>
        </h3>
        {table(mine, "Nothing in progress. Start one here or from a big idea.")}
      </section>
      <section>
        <h3 className="mb-2 font-semibold">
          Sent <span className="font-normal text-muted">({sent.length})</span>
        </h3>
        {table(sent, "No copy platforms sent yet.")}
      </section>
    </div>
  );
}
