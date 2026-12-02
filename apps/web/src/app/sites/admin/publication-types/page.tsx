import Link from "next/link";
import { platformTx } from "@pubcommand/db";
import { Button, Input } from "@pubcommand/ui";
import { Denied, Flash, PageHeader } from "@/components/ui";
import { ispyStaff } from "@/features/ispy/console-auth";
import { MODEL_GROUP_LABEL, MODEL_GROUPS, ungradedReason } from "@/features/publication-types/core";
import { BUILT_IN_KEYS, loadPublicationTypes, typeUsage } from "@/features/publication-types/store";
import {
  archivePublicationTypeAction,
  createPublicationTypeAction,
  movePublicationTypeAction,
  restorePublicationTypeAction,
  updatePublicationTypeAction,
} from "@/features/publication-types/actions";

export const metadata = { title: "Publication types" };

const select = "pc-control w-full min-h-11";
const label = "flex min-w-0 flex-col gap-1 text-xs font-semibold text-muted";
const GRADING_HELP = "Decides which promos this type's promos are compared with. Only Front-end and Back-end promos get a grade today.";

const count = (n: number) => `${n} publication${n === 1 ? "" : "s"}`;

/**
 * Console → Admin Settings → Publication types: the site-wide list every publication picks its type from (Front-end,
 * Back-end, Pro…). Add, rename, set how the Promo Model grades it, reorder, archive. Same permission as Publications.
 * Each type is a read line; its fields open under Edit.
 */
export default async function PublicationTypesPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const staff = await ispyStaff();
  if (!staff) return <Denied title="You need access to Publications to edit publication types." />;
  const query = await searchParams;
  const [types, usage] = await Promise.all([loadPublicationTypes({ fresh: true }), platformTx((tx) => typeUsage(tx))]);
  const live = types.filter((t) => !t.archivedAt);
  const archived = types.filter((t) => t.archivedAt);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Publication types"
        description="Each publication picks one of these types. Pickers list them in this order. In the wiki, a type other than Front-end or Back-end gets its own section after the type listed above it."
        actions={<Link href="/publications/publications" className="inline-flex min-h-11 items-center text-sm font-semibold text-accent hover:underline">Publications</Link>}
      />
      <Flash error={query.error} notice={query.notice} />

      <section className="rounded-lg border border-line bg-white p-4">
        <h2 className="font-semibold">Types</h2>
        <ul className="mt-2 divide-y divide-line">
          {live.map((t, i) => {
            const builtIn = BUILT_IN_KEYS.has(t.key);
            const note = ungradedReason(types, t.key);
            return (
              <li key={t.key} className="py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{t.label}</p>
                    <p className="text-xs text-muted">
                      Graded as {MODEL_GROUP_LABEL[t.modelGroup]} · {count(usage.get(t.key) ?? 0)}
                      {note ? ` · ${note}` : ""}
                    </p>
                  </div>
                  <form action={movePublicationTypeAction}>
                    <input type="hidden" name="key" value={t.key} />
                    <input type="hidden" name="direction" value="up" />
                    <Button type="submit" variant="secondary" size="sm" disabled={i === 0} aria-label={`Move ${t.label} up`}>↑</Button>
                  </form>
                  <form action={movePublicationTypeAction}>
                    <input type="hidden" name="key" value={t.key} />
                    <input type="hidden" name="direction" value="down" />
                    <Button type="submit" variant="secondary" size="sm" disabled={i === live.length - 1} aria-label={`Move ${t.label} down`}>↓</Button>
                  </form>
                  {builtIn ? null : (
                    <form action={archivePublicationTypeAction}>
                      <input type="hidden" name="key" value={t.key} />
                      <Button type="submit" variant="secondary" size="sm">Archive</Button>
                    </form>
                  )}
                </div>
                <details className="mt-2">
                  <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-semibold text-accent">Edit</summary>
                  <form action={updatePublicationTypeAction} className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
                    <input type="hidden" name="key" value={t.key} />
                    <label className={label}>
                      Name
                      <Input name="label" defaultValue={t.label} maxLength={60} required />
                    </label>
                    {builtIn ? (
                      <div className={label}>
                        Graded by the Promo Model as
                        <p className="flex min-h-11 items-center text-sm font-normal text-ink">{MODEL_GROUP_LABEL[t.modelGroup]} (fixed)</p>
                      </div>
                    ) : (
                      <label className={label}>
                        Graded by the Promo Model as
                        <select name="modelGroup" defaultValue={t.modelGroup} className={select}>
                          {MODEL_GROUPS.map((g) => <option key={g} value={g}>{MODEL_GROUP_LABEL[g]}</option>)}
                        </select>
                      </label>
                    )}
                    <Button type="submit">Save</Button>
                    <p className="text-xs text-muted sm:col-span-3">{GRADING_HELP}</p>
                  </form>
                </details>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="rounded-lg border border-line bg-white p-4">
        <h2 className="font-semibold">Add a type</h2>
        <form action={createPublicationTypeAction} className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
          <label className={label}>
            Name
            <Input name="label" maxLength={60} required placeholder="e.g. Pro" />
          </label>
          <label className={label}>
            Graded by the Promo Model as
            <select name="modelGroup" defaultValue="own" className={select}>
              {MODEL_GROUPS.map((g) => <option key={g} value={g}>{MODEL_GROUP_LABEL[g]}</option>)}
            </select>
          </label>
          <Button type="submit">Add type</Button>
          <p className="text-xs text-muted sm:col-span-3">{GRADING_HELP}</p>
        </form>
      </section>

      {archived.length ? (
        <section className="rounded-lg border border-line bg-white p-4">
          <h2 className="font-semibold">Archived</h2>
          <p className="mt-1 text-sm text-muted">Not offered in pickers. Publications that still have one keep it and keep showing it.</p>
          <ul className="mt-3 divide-y divide-line">
            {archived.map((t) => (
              <li key={t.key} className="flex min-h-11 flex-wrap items-center gap-3 py-2">
                <span className="min-w-0 flex-1 text-sm">
                  <b>{t.label}</b> <span className="text-muted">· {count(usage.get(t.key) ?? 0)}</span>
                </span>
                <form action={restorePublicationTypeAction}>
                  <input type="hidden" name="key" value={t.key} />
                  <Button type="submit" variant="secondary" size="sm">Restore</Button>
                </form>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
