"use client";

import { useMemo, useState } from "react";
import { useFormStatus } from "react-dom";
import { quickAddBrandAction, quickAddGuruAction, quickAddPublicationAction, quickAddPublisherAction } from "./bulk-actions";

/**
 * "+ Add …" on a Publications directory: a small inline form with only the essential fields. Pickers cascade from
 * the publisher (its brands, publications and editors). The server refuses a duplicate name or alias and lands on the
 * new record's profile (quick-add.ts).
 */

type Opt = { id: string; name: string };
type PublisherOpt = Opt & { feed: string };
type Owned = Opt & { publisherId: string | null };

export type QuickAddOptions = {
  publishers: PublisherOpt[];
  brands: Owned[];
  publications: Owned[];
  /** Gurus who count as gurus (editors): not removed, not contributor-only. */
  editors: Owned[];
  /** Organizations with no publisher yet. */
  organizations: Opt[];
  feeds: { value: string; label: string }[];
  types: { value: string; label: string }[];
  /** Publication types (Console → Admin Settings → Publication types): live ones, in list order. */
  publicationTypes: { value: string; label: string }[];
};

const input = "pc-control w-full min-h-11";
const label = "flex min-w-0 flex-col gap-1 text-xs font-semibold text-muted";

function Save({ noun }: { noun: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className="inline-flex min-h-11 items-center justify-center rounded-md bg-accent px-4 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-60">
      {pending ? "Adding…" : `Add ${noun}`}
    </button>
  );
}

function PublisherPick({ options, value, onChange }: { options: PublisherOpt[]; value: string; onChange: (v: string) => void }) {
  return (
    <label className={label}>
      Publisher (required)
      <select name="publisherId" required value={value} onChange={(e) => onChange(e.target.value)} className={input}>
        <option value="">Pick a publisher…</option>
        {options.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
    </label>
  );
}

export function QuickAdd({ kind, back, options }: { kind: "publisher" | "brand" | "publication" | "guru"; back: string; options: QuickAddOptions }) {
  const [open, setOpen] = useState(false);
  const [publisherId, setPublisherId] = useState("");
  const mine = <T extends Owned>(rows: T[]) => rows.filter((r) => r.publisherId === publisherId);
  const brands = useMemo(() => options.brands.filter((r) => r.publisherId === publisherId), [options.brands, publisherId]);
  const noun = kind;
  const action = kind === "publisher" ? quickAddPublisherAction : kind === "brand" ? quickAddBrandAction : kind === "publication" ? quickAddPublicationAction : quickAddGuruAction;
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="inline-flex min-h-11 items-center rounded-md bg-accent px-3 text-sm font-semibold text-white hover:opacity-90">
        + Add {noun}
      </button>
    );
  }
  return (
    <div className="w-full rounded-lg border border-line bg-white p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">Add a {noun}</h2>
        <button type="button" onClick={() => setOpen(false)} className="inline-flex min-h-11 items-center px-2 text-sm font-semibold text-muted hover:text-ink">Cancel</button>
      </div>
      <form action={action} className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <input type="hidden" name="back" value={back} />
        <label className={label}>
          Name (required)
          <input name="name" required maxLength={kind === "guru" ? 120 : 200} autoFocus className={input} />
        </label>
        {kind === "publisher" ? (
          <>
            <label className={label}>
              Type
              <select name="type" defaultValue="COMPETITOR" className={input}>
                {options.types.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
            </label>
            <label className={label}>
              Feed
              <select name="feed" defaultValue={options.feeds[0]?.value} className={input}>
                {options.feeds.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
              </select>
            </label>
            <label className={label}>
              Linked organization (optional)
              <select name="organizationId" defaultValue="" className={input}>
                <option value="">(none)</option>
                {options.organizations.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
            </label>
          </>
        ) : (
          <PublisherPick options={options.publishers} value={publisherId} onChange={setPublisherId} />
        )}
        {kind === "publication" ? (
          <>
            <label className={label}>
              Brand (optional)
              <select name="brandId" defaultValue="" key={`b-${publisherId}`} disabled={!brands.length} className={input}>
                <option value="">{publisherId && !brands.length ? "(this publisher has no brands)" : "(none)"}</option>
                {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </label>
            <label className={label}>
              Pub code
              <input name="code" maxLength={40} placeholder="e.g. XAI" className={`${input} uppercase`} />
            </label>
            <label className={label}>
              Publication type
              <select name="funnel" defaultValue="" className={input}>
                <option value="">Not set</option>
                {options.publicationTypes.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
            </label>
            <label className={label}>
              Editor (optional)
              <select name="editorGuruId" defaultValue="" key={`e-${publisherId}`} className={input}>
                <option value="">(none)</option>
                {options.editors.filter((g) => !g.publisherId || g.publisherId === publisherId).map((g) => (
                  <option key={g.id} value={g.id}>{g.name}{g.publisherId ? "" : " (no publisher yet)"}</option>
                ))}
              </select>
            </label>
          </>
        ) : null}
        {kind === "guru" ? (
          <fieldset className="md:col-span-2">
            <legend className="mb-1 text-xs font-semibold text-muted">Editor of (optional)</legend>
            {!publisherId ? (
              <p className="text-sm text-muted">Pick the publisher to see its publications.</p>
            ) : mine(options.publications).length ? (
              <div className="grid max-h-56 grid-cols-1 gap-1 overflow-y-auto rounded-md border border-line p-2 sm:grid-cols-2">
                {mine(options.publications).map((p) => (
                  <label key={p.id} className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
                    <input type="checkbox" name="editorOf" value={p.id} className="h-4 w-4" />
                    {p.name}
                  </label>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted">This publisher has no publications yet.</p>
            )}
          </fieldset>
        ) : null}
        <p className="text-xs text-muted md:col-span-2">
          {kind === "guru"
            ? "One publisher per guru. Add contributors (support staff in emails) in Manage gurus: they do not count as gurus."
            : "A record with the same name or alias is never added twice: you get a link to the one that exists."}
        </p>
        <div className="md:col-span-2"><Save noun={noun} /></div>
      </form>
    </div>
  );
}
