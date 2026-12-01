"use client";

import { useEffect, useMemo, useRef, useState } from "react";

export type NewPromoRegistryData = {
  publishers: { id: string; label: string }[];
  publications: { id: string; label: string; publisherId: string; guruIds: string[]; editorIds: string[] }[];
  gurus: { id: string; label: string; publisherIds: string[] }[];
};

/**
 * Publisher, publication and gurus for a NEW promo (the upload form), from the Publications registry, cascading in the
 * browser so the chosen file and pasted copy are kept: a publisher limits the publications and gurus; a publication
 * sets its publisher and checks its only editor (or its only guru). Publisher and at least one guru are required; the
 * server checks again (features/promos/actions.ts createPromo).
 */
export function NewPromoRegistryFields({
  data,
  suggestCodes,
}: {
  data: NewPromoRegistryData;
  /** The creative code field's suggestions: Reporting's creative codes for the publication's pub code (a server action). */
  suggestCodes?: (publicationId: string) => Promise<string[]>;
}) {
  const [publisherId, setPublisherId] = useState("");
  const [publicationId, setPublicationId] = useState("");
  const [guruIds, setGuruIds] = useState<string[]>([]);
  const [q, setQ] = useState("");
  // Reporting's creative codes for the chosen publication (its pub code is Reporting's item code), kept with the
  // publication they belong to so a stale list is never shown.
  const [suggested, setSuggested] = useState<{ publicationId: string; codes: string[] }>({ publicationId: "", codes: [] });
  const codes = publicationId && suggested.publicationId === publicationId ? suggested.codes : [];
  useEffect(() => {
    if (!publicationId || !suggestCodes) return;
    let live = true;
    suggestCodes(publicationId)
      .then((list) => {
        if (live) setSuggested({ publicationId, codes: list });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [publicationId, suggestCodes]);
  // Keeps the form from being sent with no guru (the browser shows the message on submit).
  const guard = useRef<HTMLInputElement>(null);
  useEffect(() => guard.current?.setCustomValidity(guruIds.length ? "" : "Choose at least one guru (the promo's editor)."), [guruIds]);
  const publication = data.publications.find((p) => p.id === publicationId) ?? null;
  const publications = useMemo(() => data.publications.filter((p) => !publisherId || p.publisherId === publisherId), [data.publications, publisherId]);
  const gurus = useMemo(() => {
    const key = q.trim().toLowerCase();
    const scoped = publication
      ? data.gurus.filter((g) => publication.guruIds.includes(g.id))
      : publisherId
        ? data.gurus.filter((g) => g.publisherIds.includes(publisherId))
        : data.gurus;
    const shown = key ? scoped.filter((g) => g.label.toLowerCase().includes(key)) : scoped;
    // Chosen gurus always stay in the list.
    const chosen = data.gurus.filter((g) => guruIds.includes(g.id) && !shown.includes(g));
    return [...chosen, ...shown.slice(0, 200)];
  }, [data.gurus, publication, publisherId, q, guruIds]);

  const pickPublication = (id: string) => {
    setPublicationId(id);
    const pub = data.publications.find((p) => p.id === id);
    if (!pub) return;
    setPublisherId(pub.publisherId);
    // Its only editor (or its only guru) comes with it.
    const editor = pub.editorIds.length === 1 ? pub.editorIds[0]! : pub.guruIds.length === 1 ? pub.guruIds[0]! : null;
    if (editor) setGuruIds((now) => (now.includes(editor) ? now : [...now, editor]));
  };
  const pickPublisher = (id: string) => {
    setPublisherId(id);
    if (publication && publication.publisherId !== id) setPublicationId("");
  };
  const toggle = (id: string, on: boolean) => setGuruIds((now) => (on ? [...new Set([...now, id])] : now.filter((g) => g !== id)));

  return (
    <fieldset className="space-y-3 rounded-lg border border-line p-4">
      <legend className="px-1 text-sm font-semibold">Publisher and guru (required)</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="new-publisher" className="text-sm font-medium">
            Publisher
          </label>
          <select id="new-publisher" name="publisherId" required value={publisherId} onChange={(e) => pickPublisher(e.target.value)} className="pc-control mt-1 w-full">
            <option value="">Choose a publisher</option>
            {data.publishers.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="new-publication" className="text-sm font-medium">
            Publication <span className="font-normal text-muted">(fills its publisher and editor)</span>
          </label>
          <select id="new-publication" name="publicationId" value={publicationId} onChange={(e) => pickPublication(e.target.value)} className="pc-control mt-1 w-full">
            <option value="">Not set</option>
            {publications.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-medium">Gurus{publication ? " of this publication" : publisherId ? " of this publisher" : ""}</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search gurus" aria-label="Search gurus" className="pc-control min-h-9 w-48 text-sm" />
        </div>
        {gurus.length ? (
          <div className="mt-1 grid max-h-56 gap-1 overflow-y-auto pb-1 sm:grid-cols-2">
            {gurus.map((o) => (
              <label key={o.id} className="flex min-h-9 items-center gap-2 text-sm">
                <input type="checkbox" name="guruId" value={o.id} checked={guruIds.includes(o.id)} onChange={(e) => toggle(o.id, e.target.checked)} />
                {o.label}
              </label>
            ))}
          </div>
        ) : (
          <p className="mt-1 text-sm text-muted">No gurus in the registry for this choice. Ask an admin to add one under Publications.</p>
        )}
        <input ref={guard} tabIndex={-1} aria-hidden defaultValue="" className="pointer-events-none block h-0 w-full opacity-0" />
        {!guruIds.length ? <p className="mt-2 text-xs text-muted">Choose at least one guru: the promo&apos;s editor.</p> : null}
      </div>
      {suggestCodes ? (
        <div>
          <label htmlFor="promoCode" className="text-sm font-medium">
            Creative code <span className="font-normal text-muted">(optional)</span>
          </label>
          <input id="promoCode" name="promoCode" maxLength={80} list="reporting-codes" placeholder="e.g. TPU UNICORN - 1" className="pc-control mt-1 w-full" autoComplete="off" />
          <datalist id="reporting-codes">
            {codes.map((code) => (
              <option key={code} value={code} />
            ))}
          </datalist>
          <p className="mt-1 text-xs text-muted">
            {codes.length
              ? `${codes.length} codes from Reporting for this publication: start typing or pick one.`
              : "As in Reporting. Results and the Mail date come from Reporting by this code; pick a publication to see its codes."}
          </p>
        </div>
      ) : null}
    </fieldset>
  );
}
