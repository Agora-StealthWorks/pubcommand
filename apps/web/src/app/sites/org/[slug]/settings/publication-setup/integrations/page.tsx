import { tenantDb } from "@pubcommand/db";
import { Badge } from "@pubcommand/ui";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Denied, Flash } from "@/components/ui";
import { pubsetupPage } from "@/features/pubsetup/guard";
import { PubChip } from "@/features/pubsetup/ui";
import { publicationSmsProblems } from "../../../../../../../../../../modules/funnels/sms";

/** Publication Setup → Integrations: every publication's own connections (SMS signup today). */
export default async function IntegrationsPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { slug } = await params;
  const query = await searchParams;
  const access = await pubsetupPage(slug);
  if (access.kind === "missing") notFound();
  if (access.kind === "denied") return <Denied title={access.title} />;
  const { ctx } = access;
  const db = tenantDb(ctx.resolved.id);
  const [pubs, usage] = await Promise.all([
    db.calendarPublication.findMany({
      where: { brandId: ctx.brand.id, deletedAt: null },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: { id: true, code: true, name: true, color: true, smsEnabled: true, smsApiUrl: true, smsSystem: true, smsListCodes: true, smsSourceCode: true, smsCampaignName: true },
    }),
    db.funnelSmsForm.groupBy({ by: ["publicationId"], where: { publicationId: { not: null } }, _count: { _all: true } }),
  ]);
  const formsByPub = new Map(usage.map((row) => [row.publicationId, row._count._all]));
  return (
    <div className="space-y-4">
      <Flash error={query.error} notice={query.notice} />
      <p className="text-sm text-muted">
        Each publication connects its own accounts here. Nothing is shared across publications. <strong>SMS signup</strong> sends funnel SMS sign-ups to the publication&apos;s texting list (the Oxford Group SMS signup API, which feeds Iterable).
      </p>
      <div className="overflow-hidden rounded-xl border border-line bg-white">
        <table className="w-full text-sm">
          <thead className="bg-canvas text-left text-xs uppercase tracking-wider text-muted">
            <tr>
              <th className="px-4 py-2">Publication</th>
              <th className="px-4 py-2">SMS signup</th>
              <th className="hidden px-4 py-2 sm:table-cell">List code(s)</th>
              <th className="hidden px-4 py-2 sm:table-cell">SMS forms using it</th>
              <th className="px-4 py-2" />
            </tr>
          </thead>
          <tbody>
            {pubs.map((pub) => {
              const problems = publicationSmsProblems(pub);
              return (
                <tr key={pub.id} className="border-t border-line">
                  <td className="px-4 py-2">
                    <span className="flex flex-wrap items-center gap-2">
                      <PubChip code={pub.code} color={pub.color} />
                      <span className="[overflow-wrap:anywhere]">{pub.name}</span>
                    </span>
                  </td>
                  <td className="px-4 py-2">{pub.smsEnabled && !problems.length ? <Badge tone="ok">Connected</Badge> : pub.smsEnabled ? <Badge tone="warn">Incomplete</Badge> : <Badge>Not connected</Badge>}</td>
                  <td className="hidden px-4 py-2 font-mono text-xs sm:table-cell">{pub.smsListCodes ?? "—"}</td>
                  <td className="hidden px-4 py-2 sm:table-cell">{formsByPub.get(pub.id) ?? 0}</td>
                  <td className="px-4 py-2 text-right">
                    <Link href={`/settings/publication-setup/integrations/${pub.id}`} className="inline-flex min-h-11 items-center font-semibold text-accent hover:underline">
                      Set up
                    </Link>
                  </td>
                </tr>
              );
            })}
            {pubs.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-muted">
                  No publications yet.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}
