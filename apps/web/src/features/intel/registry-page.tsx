import { Badge, Button, Input, Label } from "@pubcommand/ui";
import Link from "next/link";
import { Denied, Flash } from "@/components/ui";
import { TableScroll } from "@/components/table-scroll";
import { ENTITY_KINDS, ENTITY_LABELS, type EntityKind } from "../../../../../modules/intel/index";
import { intelAccess } from "./context";
import { createEntity, rebuildLinks, toggleEntityIgnored } from "./more-actions";
import { listTopics, readRegistryFilters, registryCounts, registryUses } from "./registry";

export function RegistryTabs({ kind, counts }: { kind: EntityKind; counts: Record<EntityKind, number> }) {
  return (
    <nav className="mb-4 flex max-w-full flex-wrap gap-1" aria-label="Registry">
      {ENTITY_KINDS.map((item) => (
        <Link
          key={item}
          href={ENTITY_LABELS[item].route}
          className={`inline-flex min-h-9 items-center gap-1 rounded-full border px-3 text-sm font-semibold ${item === kind ? "border-accent bg-accent text-white" : "border-line bg-white text-ink hover:bg-canvas"}`}
        >
          {ENTITY_LABELS[item].many}
          <span className={item === kind ? "text-white/80" : "text-muted"}>{counts[item]}</span>
        </Link>
      ))}
    </nav>
  );
}

function RebuildLinks({ kind }: { kind: EntityKind }) {
  return (
    <form action={rebuildLinks} className="space-y-2 rounded-xl border border-line bg-white p-4">
      <input type="hidden" name="kind" value={kind} />
      <h3 className="text-sm font-semibold uppercase tracking-wide text-muted">Rebuild links</h3>
      <p className="text-sm text-muted">Re-link emails and videos to gurus, lists and topics after a guru or list was added or renamed in Publications. New mail is linked automatically.</p>
      <Button type="submit" variant="secondary" size="sm">
        Rebuild links
      </Button>
    </form>
  );
}

/** Gurus and lists: the Publications registry's records this brand's captures name. Read-only here. */
async function RegistryUsePage({ kind, scope, search }: { kind: "expert" | "list"; scope: { organizationId: string; brand: { id: string }; canWrite: boolean }; search: Record<string, string | undefined> }) {
  const [rows, counts] = await Promise.all([registryUses(scope.organizationId, scope.brand.id, kind), registryCounts(scope.organizationId, scope.brand.id)]);
  const label = ENTITY_LABELS[kind];
  return (
    <div className="min-w-0">
      <Flash error={search.error} notice={search.notice} />
      <RegistryTabs kind={kind} counts={counts} />
      <p className="mb-4 max-w-3xl text-sm text-muted">
        {kind === "expert"
          ? "The gurus your captured emails and videos name, from the Publications registry: an expert the AI reads in a capture is linked when it matches a guru's name or alias exactly (editors only). Names that match no guru stay as text on the capture."
          : "The mailing lists your captured emails come from, from the Publications registry (lists live under their publication): matched by the sender's name against a list's name or synonyms, within the email's publisher."}{" "}
        Gurus and lists are added and edited in the admin console under <strong>Publications</strong>, so every app uses the same ones.
      </p>
      <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <section className="min-w-0">
          <p className="mb-2 text-sm text-muted">
            {rows.length} {rows.length === 1 ? label.one.toLowerCase() : label.many.toLowerCase()}
          </p>
          {rows.length === 0 ? (
            <div className="rounded-xl border border-line bg-white p-6 text-sm text-muted">No {label.many.toLowerCase()} linked yet. They are linked as emails and videos are added and read.</div>
          ) : (
            <TableScroll>
              <table className="w-full min-w-[480px] border-separate border-spacing-0 overflow-hidden rounded-xl border border-line bg-white text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wide text-muted">
                    <th className="border-b border-line px-3 py-2 font-semibold">{label.one}</th>
                    <th className="border-b border-line px-3 py-2 font-semibold">{kind === "list" ? "Publisher · publication" : "Publisher"}</th>
                    <th className="border-b border-line px-3 py-2 text-right font-semibold">{kind === "list" ? "Emails" : "Emails & videos"}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id} className="align-top">
                      <td className="pc-break border-b border-line px-3 py-2 font-semibold text-ink">{row.name}</td>
                      <td className="pc-break border-b border-line px-3 py-2 text-ink">
                        {[row.publisher, row.publication].filter(Boolean).join(" · ") || <span className="text-muted">—</span>}
                      </td>
                      <td className="border-b border-line px-3 py-2 text-right tabular-nums">
                        <Link href={`/ispy/captures?${kind}=${row.id}`} className="underline">
                          {row.count}
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          )}
        </section>
        {scope.canWrite ? (
          <aside className="min-w-0 space-y-4">
            <RebuildLinks kind={kind} />
          </aside>
        ) : null}
      </div>
    </div>
  );
}

export async function RegistryPage({ slug, kind, search }: { slug: string; kind: EntityKind; search: Record<string, string | undefined> }) {
  const access = await intelAccess("read", slug);
  if (!access.ok) return <Denied title={access.error} />;
  const { scope } = access;
  if (kind !== "topic") return <RegistryUsePage kind={kind} scope={scope} search={search} />;
  const filters = readRegistryFilters(search);
  const [rows, counts] = await Promise.all([listTopics(scope.organizationId, scope.brand.id, filters), registryCounts(scope.organizationId, scope.brand.id)]);
  const label = ENTITY_LABELS.topic;
  const route = label.route;
  const back = `${route}${Object.keys(search).some((key) => ["q", "show", "sort"].includes(key)) ? `?${new URLSearchParams(Object.entries(filters).filter(([, value]) => value) as [string, string][]).toString()}` : ""}`;
  const filtered = Boolean(filters.q || filters.show !== "active");

  return (
    <div className="min-w-0">
      <Flash error={search.error} notice={search.notice} />
      <RegistryTabs kind="topic" counts={counts} />
      <p className="mb-4 max-w-3xl text-sm text-muted">
        What the sends are about, from the AI extraction. Merge near-duplicates so counts add up. Ignored topics stay linked (so they are not re-created) but are hidden from filters and counts.
      </p>

      <form action={route} className="mb-4 grid gap-3 rounded-xl border border-line bg-white p-4 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.4fr)_repeat(2,minmax(0,1fr))_auto]">
        <div className="min-w-0">
          <Label htmlFor="registry-q">Search</Label>
          <Input id="registry-q" name="q" defaultValue={filters.q} placeholder="Topic name" className="mt-1" />
        </div>
        <div className="min-w-0">
          <Label htmlFor="registry-show">Show</Label>
          <select id="registry-show" name="show" defaultValue={filters.show} className="pc-control mt-1 w-full">
            <option value="active">Active</option>
            <option value="ignored">Ignored</option>
            <option value="all">All</option>
          </select>
        </div>
        <div className="min-w-0">
          <Label htmlFor="registry-sort">Sort</Label>
          <select id="registry-sort" name="sort" defaultValue={filters.sort} className="pc-control mt-1 w-full">
            <option value="count">Most used</option>
            <option value="name">Name</option>
          </select>
        </div>
        <div className="flex items-end gap-2">
          <Button type="submit" variant="secondary" className="w-full sm:w-auto">
            Filter
          </Button>
          {filtered ? (
            <Link href={route} className="inline-flex min-h-10 items-center px-2 text-sm text-muted underline">
              Clear
            </Link>
          ) : null}
        </div>
      </form>

      <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <section className="min-w-0">
          <p className="mb-2 text-sm text-muted">
            {rows.length} {rows.length === 1 ? "topic" : "topics"}
            {rows.length === 2000 ? " (first 2,000)" : ""}
          </p>
          {rows.length === 0 ? (
            <div className="rounded-xl border border-line bg-white p-6 text-sm text-muted">{filtered ? "Nothing matches these filters." : "No topics yet. They are filled in as emails are added and extracted."}</div>
          ) : (
            <TableScroll>
              <table className="w-full min-w-[480px] border-separate border-spacing-0 overflow-hidden rounded-xl border border-line bg-white text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wide text-muted">
                    <th className="border-b border-line px-3 py-2 font-semibold">Topic</th>
                    <th className="border-b border-line px-3 py-2 text-right font-semibold">Emails &amp; videos</th>
                    {scope.canWrite ? <th className="border-b border-line px-3 py-2" /> : null}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id} className="align-top">
                      <td className="border-b border-line px-3 py-2">
                        <Link href={`/ispy/registry/${row.id}`} className="pc-break font-semibold text-accent underline">
                          {row.name}
                        </Link>
                        {row.ignored ? <Badge className="ml-1">ignored</Badge> : null}
                        {row.aliases.length ? (
                          <p className="pc-break text-xs text-muted">
                            also: {row.aliases.slice(0, 4).join(", ")}
                            {row.aliases.length > 4 ? ` +${row.aliases.length - 4}` : ""}
                          </p>
                        ) : null}
                      </td>
                      <td className="border-b border-line px-3 py-2 text-right tabular-nums">
                        <Link href={`/ispy/captures?topic=${row.id}`} className="underline">
                          {row.count}
                        </Link>
                      </td>
                      {scope.canWrite ? (
                        <td className="border-b border-line px-3 py-2 text-right">
                          <form action={toggleEntityIgnored}>
                            <input type="hidden" name="entityId" value={row.id} />
                            <input type="hidden" name="back" value={back} />
                            <Button type="submit" variant="secondary" size="sm">
                              {row.ignored ? "Restore" : "Ignore"}
                            </Button>
                          </form>
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          )}
        </section>

        {scope.canWrite ? (
          <aside className="min-w-0 space-y-4">
            <form action={createEntity} className="space-y-2 rounded-xl border border-line bg-white p-4">
              <h3 className="text-sm font-semibold uppercase tracking-wide text-muted">Add topic</h3>
              <div>
                <Label htmlFor="new-entity-name">Name</Label>
                <Input id="new-entity-name" name="name" required className="mt-1" />
              </div>
              <div>
                <Label htmlFor="new-entity-aliases">Aliases</Label>
                <Input id="new-entity-aliases" name="aliases" placeholder="Comma separated" className="mt-1" />
              </div>
              <Button type="submit" size="sm">
                Add
              </Button>
            </form>
            <RebuildLinks kind="topic" />
          </aside>
        ) : null}
      </div>
    </div>
  );
}
