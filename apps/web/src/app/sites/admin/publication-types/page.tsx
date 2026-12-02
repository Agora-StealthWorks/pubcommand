import Link from "next/link";
import { platformTx } from "@pubcommand/db";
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

const input = "pc-control w-full min-h-11";
const label = "flex min-w-0 flex-col gap-1 text-xs font-semibold text-muted";
const btn = "inline-flex min-h-11 items-center justify-center rounded-md border border-line bg-white px-3 text-sm font-semibold text-ink hover:border-accent disabled:opacity-40";
const btnPrimary = "inline-flex min-h-11 items-center justify-center rounded-md bg-accent px-4 text-sm font-semibold text-white hover:opacity-90";

/**
 * Console → Admin Settings → Publication types: the site-wide list every publication picks its type from (Front-end,
 * Back-end, Pro…). Add, rename, set how the Promo Model grades it, reorder, archive. Same permission as Publications.
 */
export default async function PublicationTypesPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const staff = await ispyStaff();
  if (!staff) return <Denied title="Publication types needs the platform.ispy.manage permission" />;
  const query = await searchParams;
  const [types, usage] = await Promise.all([loadPublicationTypes({ fresh: true }), platformTx((tx) => typeUsage(tx))]);
  const live = types.filter((t) => !t.archivedAt);
  const archived = types.filter((t) => t.archivedAt);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Publication types"
        description="The types a publication can have, for every organization. Each publication picks one in Publications; the wiki gives each type its own section, in this order."
        actions={<Link href="/publications/publications" className={btn}>Publications</Link>}
      />
      <Flash error={query.error} notice={query.notice} />

      <section className="rounded-lg border border-line bg-white p-4">
        <h2 className="font-semibold">Types</h2>
        <p className="mt-1 text-sm text-muted">
          &ldquo;Graded by the Promo Model as&rdquo; decides which promos a publication&apos;s promos are compared with. Front-end and Back-end are the model&apos;s two groups. &ldquo;Its own group&rdquo; keeps a type&apos;s promos apart (they are not graded yet: the model grades only front-end and back-end today). The key never changes.
        </p>
        <ul className="mt-3 divide-y divide-line">
          {live.map((t, i) => {
            const builtIn = BUILT_IN_KEYS.has(t.key);
            const note = ungradedReason(types, t.key);
            return (
              <li key={t.key} className="flex flex-col gap-3 py-3 lg:flex-row lg:items-end">
                <form action={updatePublicationTypeAction} className="grid min-w-0 flex-1 grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
                  <input type="hidden" name="key" value={t.key} />
                  <label className={label}>
                    Name
                    <input name="label" defaultValue={t.label} maxLength={60} required className={input} />
                  </label>
                  <label className={label}>
                    Graded by the Promo Model as
                    {builtIn ? (
                      <input value={MODEL_GROUP_LABEL[t.modelGroup]} readOnly disabled className={input} />
                    ) : (
                      <select name="modelGroup" defaultValue={t.modelGroup} className={input}>
                        {MODEL_GROUPS.map((g) => <option key={g} value={g}>{MODEL_GROUP_LABEL[g]}</option>)}
                      </select>
                    )}
                  </label>
                  <button type="submit" className={btnPrimary}>Save</button>
                  <p className="text-xs text-muted sm:col-span-3">
                    Key <code>{t.key}</code> · {usage.get(t.key) ?? 0} publication{(usage.get(t.key) ?? 0) === 1 ? "" : "s"}
                    {note ? ` · ${note}` : ""}
                  </p>
                </form>
                <div className="flex gap-2">
                  <form action={movePublicationTypeAction}>
                    <input type="hidden" name="key" value={t.key} />
                    <input type="hidden" name="direction" value="up" />
                    <button type="submit" className={btn} disabled={i === 0} aria-label={`Move ${t.label} up`}>↑</button>
                  </form>
                  <form action={movePublicationTypeAction}>
                    <input type="hidden" name="key" value={t.key} />
                    <input type="hidden" name="direction" value="down" />
                    <button type="submit" className={btn} disabled={i === live.length - 1} aria-label={`Move ${t.label} down`}>↓</button>
                  </form>
                  {builtIn ? null : (
                    <form action={archivePublicationTypeAction}>
                      <input type="hidden" name="key" value={t.key} />
                      <button type="submit" className={btn}>Archive</button>
                    </form>
                  )}
                </div>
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
            <input name="label" maxLength={60} required placeholder="e.g. Pro" className={input} />
          </label>
          <label className={label}>
            Graded by the Promo Model as
            <select name="modelGroup" defaultValue="own" className={input}>
              {MODEL_GROUPS.map((g) => <option key={g} value={g}>{MODEL_GROUP_LABEL[g]}</option>)}
            </select>
          </label>
          <button type="submit" className={btnPrimary}>Add type</button>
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
                  <b>{t.label}</b> <span className="text-muted">· {usage.get(t.key) ?? 0} publication{(usage.get(t.key) ?? 0) === 1 ? "" : "s"}</span>
                </span>
                <form action={restorePublicationTypeAction}>
                  <input type="hidden" name="key" value={t.key} />
                  <button type="submit" className={btn}>Restore</button>
                </form>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
