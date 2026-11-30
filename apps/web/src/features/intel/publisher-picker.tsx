"use client";

import { Button, Label } from "@pubcommand/ui";
import { useMemo, useState } from "react";
import type { PublisherPicker } from "./video-publisher";

const TYPE_LABELS: Record<string, string> = { INTERNAL: "Internal", COMPETITOR: "External", AFFILIATE: "Affiliate", UNKNOWN: "Unsorted", GROUP: "Group" };

/**
 * Set Publisher: the iSpy publisher list. An internal publisher then offers
 * its organization's brands, and the chosen brand's publications. External
 * publishers have neither: their name is all a promo needs.
 */
export function PublisherPickerForm(props: {
  action: (formData: FormData) => Promise<void>;
  /** The hidden id field, e.g. { name: "videoId", value } or { name: "emailId", value }. */
  target: { name: "videoId" | "emailId"; value: string };
  picker: PublisherPicker;
  value: { publisherId: string | null; brandId: string | null; publicationId: string | null; publicationName?: string | null; publicationCode?: string | null };
}) {
  const { picker } = props;
  const [publisherId, setPublisherId] = useState(props.value.publisherId ?? "");
  const [brandId, setBrandId] = useState(props.value.brandId ?? "");
  const [publicationId, setPublicationId] = useState(props.value.publicationId ?? "");

  const publisher = picker.publishers.find((row) => row.id === publisherId) ?? null;
  const brands = useMemo(() => (publisher?.organizationId ? picker.brands.filter((brand) => brand.organizationId === publisher.organizationId) : []), [picker.brands, publisher]);
  const publications = useMemo(() => (brandId ? picker.publications.filter((publication) => publication.brandId === brandId) : []), [picker.publications, brandId]);
  const internal = brands.length > 0;

  const groups = useMemo(() => {
    const internalRows = picker.publishers.filter((row) => row.organizationId);
    const externalRows = picker.publishers.filter((row) => !row.organizationId);
    return [
      { label: "Internal publishers", rows: internalRows },
      { label: "External publishers", rows: externalRows },
    ].filter((group) => group.rows.length);
  }, [picker.publishers]);

  return (
    <form action={props.action} className="mt-3 grid min-w-0 gap-2 sm:grid-cols-[repeat(3,minmax(0,1fr))_auto] sm:items-end">
      <input type="hidden" name={props.target.name} value={props.target.value} />
      <div className="min-w-0">
        <Label htmlFor={`${props.target.name}-publisher`}>Publisher</Label>
        <select
          id={`${props.target.name}-publisher`}
          name="publisherId"
          value={publisherId}
          onChange={(event) => {
            const next = picker.publishers.find((row) => row.id === event.target.value) ?? null;
            const nextBrands = next?.organizationId ? picker.brands.filter((brand) => brand.organizationId === next.organizationId) : [];
            setPublisherId(event.target.value);
            // Preselect the publisher's linked brand, or its organization's only brand.
            setBrandId(next?.brandId && nextBrands.some((brand) => brand.id === next.brandId) ? next.brandId : nextBrands.length === 1 ? nextBrands[0]!.id : "");
            setPublicationId("");
          }}
          className="pc-control mt-1 w-full"
        >
          <option value="">No publisher</option>
          {groups.map((group) => (
            <optgroup key={group.label} label={group.label}>
              {group.rows.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name}
                  {row.groupName ? ` (${row.groupName})` : ""}
                  {row.organizationId ? "" : ` · ${TYPE_LABELS[row.type] ?? row.type}`}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </div>
      {internal ? (
        <>
          <div className="min-w-0">
            <Label htmlFor={`${props.target.name}-brand`}>Brand</Label>
            <select
              id={`${props.target.name}-brand`}
              name="brandId"
              value={brandId}
              onChange={(event) => {
                setBrandId(event.target.value);
                setPublicationId("");
              }}
              className="pc-control mt-1 w-full"
            >
              <option value="">Pick a brand</option>
              {brands.map((brand) => (
                <option key={brand.id} value={brand.id}>
                  {brand.name}
                </option>
              ))}
            </select>
          </div>
          <div className="min-w-0">
            <Label htmlFor={`${props.target.name}-publication`}>Publication</Label>
            <select id={`${props.target.name}-publication`} name="publicationId" value={publicationId} onChange={(event) => setPublicationId(event.target.value)} disabled={!brandId} className="pc-control mt-1 w-full">
              <option value="">{brandId ? (publications.length ? "Pick a publication / newsletter" : "This brand has no publications") : "Pick a brand first"}</option>
              {publications.map((publication) => (
                <option key={publication.id} value={publication.id}>
                  {publication.code ? `${publication.code} · ${publication.name}` : publication.name}
                </option>
              ))}
            </select>
          </div>
        </>
      ) : publisher ? (
        <>
          <div className="min-w-0">
            <Label htmlFor={`${props.target.name}-publication-name`}>Publication</Label>
            <input
              id={`${props.target.name}-publication-name`}
              name="publicationName"
              defaultValue={props.value.publisherId === publisherId ? (props.value.publicationName ?? "") : ""}
              list={`${props.target.name}-publication-names`}
              placeholder="e.g. Strategic Intelligence"
              maxLength={200}
              className="pc-control mt-1 w-full"
            />
            <datalist id={`${props.target.name}-publication-names`}>
              {publisher.publicationNames.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </div>
          <div className="min-w-0">
            <Label htmlFor={`${props.target.name}-publication-code`}>Pub code</Label>
            <input
              id={`${props.target.name}-publication-code`}
              name="publicationCode"
              defaultValue={props.value.publisherId === publisherId ? (props.value.publicationCode ?? "") : ""}
              placeholder="e.g. WAR"
              maxLength={20}
              className="pc-control mt-1 w-full font-mono uppercase"
            />
          </div>
        </>
      ) : (
        <p className="min-w-0 text-xs text-muted sm:col-span-2">Publishers come from the iSpy list.</p>
      )}
      <Button type="submit" variant="secondary" size="sm" className="min-h-10">
        Set publisher
      </Button>
    </form>
  );
}
