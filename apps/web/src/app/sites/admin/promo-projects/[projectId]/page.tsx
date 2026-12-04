import Link from "next/link";
import { notFound } from "next/navigation";
import { Denied, PageHeader } from "@/components/ui";
import { consoleProjectStaff, loadConsoleProject } from "@/features/promo-projects/console";
import { historyLine } from "@/features/promo-projects/history";
import { fmtDayFull } from "../../../../../../../../modules/editorial/dates";

export const metadata = { title: "Promo project" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ROLE: Record<string, string> = { copywriter: "Copywriter", editor: "Editor", viewer: "Shared with" };

/** One organization's promo project, read-only (platform admins, who may read every draft). */
export default async function ConsolePromoProjectPage({ params }: { params: Promise<{ projectId: string }> }) {
  const staff = await consoleProjectStaff();
  if (!staff) return <Denied title="Promo projects are for platform admins." />;
  const { projectId } = await params;
  if (!UUID.test(projectId)) notFound();
  const loaded = await loadConsoleProject(projectId);
  if (!loaded) notFound();
  const { project: p, names } = loaded;
  const name = (id: string | null) => (id ? (names.get(id) ?? "Someone") : "—");
  const facts: [string, React.ReactNode][] = [
    ["Organization", loaded.organization?.name ?? "—"],
    ["Brand", loaded.brand],
    ["Stage", p.stage.name],
    ["Promo", p.promo.lifecycle === "draft" ? "Draft (not launched)" : "Live"],
    ["Targeted date", p.targetedDate ? fmtDayFull(p.targetedDate) : "—"],
    ["Launch date", p.launchDate ? `${fmtDayFull(p.launchDate)}${p.launchEstimated ? " (estimate)" : ""}` : "—"],
    ["Format", p.format ?? "—"],
    ["Owner", name(p.ownerId)],
    ["Drafts", String(p.drafts.length)],
  ];
  return (
    <div className="max-w-5xl space-y-4">
      <p className="text-sm">
        <Link href="/promo-projects" className="text-accent hover:underline">
          Promo projects
        </Link>{" "}
        / <span className="text-muted">{p.promo.title}</span>
      </p>
      <PageHeader title={p.promo.title} description="Read-only. The organization changes this project in Calendar → Promo projects." />
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-lg border border-line bg-white p-4">
          <h2 className="mb-2 font-semibold">Details</h2>
          <dl className="space-y-1.5 text-sm">
            {facts.map(([label, value]) => (
              <div key={label} className="flex justify-between gap-3">
                <dt className="text-muted">{label}</dt>
                <dd className="text-right font-medium">{value}</dd>
              </div>
            ))}
          </dl>
        </section>
        <section className="rounded-lg border border-line bg-white p-4">
          <h2 className="mb-2 font-semibold">People</h2>
          <ul className="space-y-1 text-sm">
            {p.people.map((x) => (
              <li key={x.userId} className="flex justify-between gap-3">
                <span>{name(x.userId)}</span>
                <span className="text-muted">{ROLE[x.role] ?? x.role}</span>
              </li>
            ))}
            {p.people.length === 0 ? <li className="text-muted">No one added yet.</li> : null}
          </ul>
          <h2 className="mb-2 mt-4 font-semibold">Copy platform versions</h2>
          <ul className="space-y-1 text-sm">
            {p.platforms.map((x) => (
              <li key={x.id}>
                v{x.versionNo} · sent {x.sentAt ? fmtDayFull(x.sentAt.toISOString().slice(0, 10)) : ""}
              </li>
            ))}
            {p.platforms.length === 0 ? <li className="text-muted">None sent.</li> : null}
          </ul>
        </section>
      </div>
      <section className="rounded-lg border border-line bg-white p-4">
        <h2 className="mb-2 font-semibold">Drafts</h2>
        <ul className="divide-y divide-line text-sm">
          {p.drafts.map((d) => (
            <li key={d.id} className="py-2">
              <details>
                <summary className="cursor-pointer">
                  <b>{d.label}</b> · {name(d.createdById)} · {fmtDayFull(d.createdAt.toISOString().slice(0, 10))} · {d.wordCount.toLocaleString("en-US")} words
                  {d.score !== null ? ` · score ${d.score}` : d.analysisStatus !== "none" ? ` · analysis ${d.analysisStatus}` : ""}
                  {d.promoVersionId ? " · live copy" : ""}
                </summary>
                {d.note ? <p className="mt-1 text-muted">“{d.note}”</p> : null}
                <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap break-words rounded border border-line bg-canvas p-2 font-sans text-xs [overflow-wrap:anywhere]">{d.text}</pre>
              </details>
            </li>
          ))}
          {p.drafts.length === 0 ? <li className="text-muted">No drafts yet.</li> : null}
        </ul>
      </section>
      <section className="rounded-lg border border-line bg-white p-4">
        <h2 className="mb-2 font-semibold">History</h2>
        <ul className="space-y-1.5 text-sm">
          {p.activity.map((a) => (
            <li key={a.id} className="grid grid-cols-[110px_minmax(0,1fr)] gap-2">
              <span className="text-muted">{fmtDayFull(a.createdAt.toISOString().slice(0, 10))}</span>
              <span className="break-words [overflow-wrap:anywhere]">{historyLine(a, name(a.actorId))}</span>
            </li>
          ))}
          {p.activity.length === 0 ? <li className="text-muted">No history yet.</li> : null}
        </ul>
      </section>
    </div>
  );
}
