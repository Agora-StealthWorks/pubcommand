import Link from "next/link";
import { feedLabel, typeLabel } from "./ui";
import { linkOrganizationPublisherAction, unlinkOrganizationPublisherAction } from "./actions";
import type { OrganizationPublisherLink } from "./link";
import { recordPath } from "./urls";

/**
 * Console → Organizations → an organization: "Publisher". Which registry publisher this organization is, how much of it
 * is in Publications, and (for staff who may) Link to publisher / Unlink. Linking brings its brands and every
 * Publication Setup record into Publications right away (link.ts).
 */
export function OrgPublisherSection({ organizationId, organizationName, data, canEdit }: { organizationId: string; organizationName: string; data: OrganizationPublisherLink; canEdit: boolean }) {
  const p = data.publisher;
  const c = data.counts;
  return (
    <section id="publisher" className="rounded-lg border border-line bg-white p-4">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Publisher</h2>
      <p className="mb-3 mt-1 text-sm text-muted">
        The publisher this organization is in Publications (the one list of publishers, brands, publications and gurus every app uses).
        Linking puts its brands and Publication Setup records (its wiki publications) under that publisher right away.
      </p>
      {p ? (
        <div className="mb-3 flex flex-col gap-1 text-sm">
          <p>
            Linked to <Link href={recordPath.publisher(p.id)} className="font-semibold text-accent hover:underline">{p.name}</Link>{" "}
            <span className="text-muted">({typeLabel(p.type)} · {feedLabel(p.feed)})</span>
          </p>
          <p className="text-muted">
            {c.registryBrands} of {c.brands} brand{c.brands === 1 ? "" : "s"} and {c.setupInRegistry} of {c.setupRecords} Publication Setup record{c.setupRecords === 1 ? "" : "s"} are in Publications · {c.publications} publication{c.publications === 1 ? "" : "s"} under {p.name}.
          </p>
        </div>
      ) : (
        <p className="mb-3 text-sm font-semibold">Not linked to a publisher yet.</p>
      )}
      {canEdit ? (
        <div className="flex flex-col gap-2 md:flex-row md:items-end">
          <form action={linkOrganizationPublisherAction} className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-end">
            <input type="hidden" name="organizationId" value={organizationId} />
            <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs font-semibold text-muted">
              {p ? "Link to another publisher" : "Link to publisher"}
              <select name="publisherId" required defaultValue={p?.id ?? ""} className="pc-control min-h-11 w-full">
                <option value="" disabled>Pick a publisher…</option>
                <option value="new">Create a new publisher with this organization&apos;s name ({organizationName})</option>
                {data.options.map((o) => (
                  <option key={o.id} value={o.id} disabled={Boolean(o.linkedTo) && o.id !== p?.id}>
                    {o.name} ({feedLabel(o.feed)}){o.linkedTo && o.id !== p?.id ? ` · linked to ${o.linkedTo}` : ""}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" className="inline-flex min-h-11 items-center justify-center rounded-md bg-accent px-4 text-sm font-semibold text-white hover:opacity-90">
              {p ? "Link and sync" : "Link to publisher"}
            </button>
          </form>
          {p ? (
            <form action={unlinkOrganizationPublisherAction}>
              <input type="hidden" name="organizationId" value={organizationId} />
              <button type="submit" className="inline-flex min-h-11 w-full items-center justify-center rounded-md border border-line bg-white px-4 text-sm font-semibold hover:bg-canvas">Unlink</button>
            </form>
          ) : null}
        </div>
      ) : (
        <p className="text-xs text-muted">Linking needs the iSpy and organization management permissions.</p>
      )}
    </section>
  );
}
