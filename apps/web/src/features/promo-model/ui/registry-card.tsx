import { Badge, Button } from "@pubcommand/ui";
import type { PromoRegistryView } from "../registry-links";
import type { RegistryOptions } from "../registry-core";
import { CascadeSelect } from "./cascade-select";
import type { PromoFormAction } from "./data";

/** The picker state the record page reads from its query (?links=1&publisherId=…&publicationId=…&guruId=…&rq=…). */
export type RegistryPicker = {
  options: RegistryOptions & { truncated: boolean };
  guruIds: string[];
  q: string;
};

const muted = "text-muted";
const legacyLine = (text: string | null) => (text ? <span className="italic text-muted" title="Old text on the promo, not linked to the registry">{text}</span> : null);

/**
 * Publisher, publication and gurus of the promo, from the Publications registry (the one place admins edit them).
 * Unlinked: the old text greyed with "Link to Publications". Writers get the pickers: options cascade from the
 * registry (a publisher limits publications and gurus; a publication sets its publisher and limits gurus).
 */
export function RegistryCard({
  registry,
  promoId,
  basePath,
  writable,
  picker,
  action,
}: {
  registry: PromoRegistryView | null | undefined;
  promoId: string;
  basePath: string;
  writable: boolean;
  /** Set while editing (?links=1). */
  picker: RegistryPicker | null;
  action: PromoFormAction | undefined;
}) {
  const r = registry;
  const editHref = `${basePath}?links=1#registry`;
  const linkCta = writable ? (
    <a href={editHref} className="ml-1 text-xs font-semibold text-accent hover:underline">
      Link to Publications
    </a>
  ) : null;
  return (
    <section id="registry" className="scroll-mt-4 space-y-3 rounded-lg border border-line bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">Publisher, publication and gurus</h2>
        {writable && !picker ? (
          <a href={editHref} className="text-sm font-semibold text-accent hover:underline">
            Change
          </a>
        ) : null}
      </div>
      <dl className="grid gap-2 text-sm sm:grid-cols-[8rem_minmax(0,1fr)]">
        <dt className={muted}>Publisher</dt>
        <dd className="pc-break">{r?.publisher ? r.publisher.name : <>{legacyLine(r?.legacy.publisher ?? null) ?? <span className={muted}>—</span>}{linkCta}</>}</dd>
        <dt className={muted}>Publication</dt>
        <dd className="pc-break">
          {r?.publication ? (
            <span className="inline-flex flex-wrap items-center gap-1.5">
              {r.publication.name}
              {r.publication.code ? <Badge>{r.publication.code}</Badge> : null}
              {r.publication.funnel ? <span className={`text-xs ${muted}`}>{(r.publication.typeLabel ?? (r.publication.funnel === "front_end" ? "Front-end" : r.publication.funnel === "back_end" ? "Back-end" : r.publication.funnel)).toLowerCase()}</span> : null}
            </span>
          ) : (
            <>{legacyLine(r?.legacy.product ?? null) ?? <span className={muted}>—</span>}{linkCta}</>
          )}
        </dd>
        <dt className={muted}>Gurus</dt>
        <dd className="pc-break">
          {r?.gurus.length ? r.gurus.map((g) => g.name).join(", ") : <>{legacyLine(r?.legacy.gurus.join(", ") || null) ?? <span className={muted}>—</span>}{linkCta}</>}
          {r?.suggestedGurus.length ? <p className={`text-xs ${muted}`}>Its publication&apos;s gurus: {r.suggestedGurus.map((g) => g.name).join(", ")}</p> : null}
        </dd>
      </dl>
      <p className={`text-xs ${muted}`}>Names come from the Publications registry: admins edit them there, in one place.</p>

      {writable && picker && action ? (
        <form action={basePath} method="get" className="space-y-3 border-t border-line pt-3">
          <input type="hidden" name="links" value="1" />
          <div>
            <label htmlFor="reg-q" className="text-xs font-semibold text-muted">
              Search the registry
            </label>
            <div className="mt-1 flex gap-2">
              <input id="reg-q" name="rq" defaultValue={picker.q} placeholder="Name, alias or pub code" className="pc-control min-w-0 flex-1" />
              <button type="submit" className="inline-flex min-h-11 items-center rounded-md border border-line bg-white px-3 text-sm font-semibold hover:bg-canvas">
                Show choices
              </button>
            </div>
          </div>
          <input type="hidden" name="promoId" value={promoId} />
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="reg-publisher" className="text-xs font-semibold text-muted">
                Publisher
              </label>
              <CascadeSelect id="reg-publisher" name="publisherId" defaultValue={picker.options.selection.publisherId} clears={["publicationId"]} className="pc-control mt-1 w-full">
                <option value="">Not set</option>
                {picker.options.publishers.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </CascadeSelect>
            </div>
            <div>
              <label htmlFor="reg-publication" className="text-xs font-semibold text-muted">
                Publication
              </label>
              <CascadeSelect id="reg-publication" name="publicationId" defaultValue={picker.options.selection.publicationId} className="pc-control mt-1 w-full">
                <option value="">Not set</option>
                {picker.options.publications.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </CascadeSelect>
            </div>
          </div>
          <fieldset>
            <legend className="text-xs font-semibold text-muted">Gurus{picker.options.selection.publicationId ? " of this publication" : picker.options.selection.publisherId ? " of this publisher" : ""}</legend>
            {picker.options.gurus.length ? (
              <div className="mt-1 grid max-h-56 gap-1 overflow-y-auto sm:grid-cols-2">
                {picker.options.gurus.map((o) => (
                  <label key={o.id} className="flex min-h-9 items-center gap-2 text-sm">
                    <input type="checkbox" name="guruId" value={o.id} defaultChecked={picker.guruIds.includes(o.id)} />
                    {o.label}
                  </label>
                ))}
              </div>
            ) : (
              <p className="mt-1 text-sm text-muted">No gurus in the registry for this choice.</p>
            )}
          </fieldset>
          {picker.options.truncated ? <p className="text-xs text-muted">Long lists are cut: search to narrow them.</p> : null}
          <p className="text-xs text-muted">A publication brings its publisher, and its guru when it has exactly one. Missing a record? Ask an admin to add it under Publications.</p>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" formAction={action} formMethod="post">
              Save links
            </Button>
            <a href={`${basePath}#registry`} className="inline-flex min-h-11 items-center rounded-md border border-line bg-white px-3.5 text-sm font-semibold hover:bg-canvas">
              Cancel
            </a>
          </div>
        </form>
      ) : null}
    </section>
  );
}
