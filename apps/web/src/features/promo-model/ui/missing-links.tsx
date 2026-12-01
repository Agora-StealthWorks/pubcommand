import type { PromoRegistryView } from "../registry-links";

/** A promo with no registry publisher or no guru (role guru): older promos made before both were required. */
export function missingPromoLinks(registry: Pick<PromoRegistryView, "publisher" | "gurus"> | null | undefined): boolean {
  return !registry?.publisher || !registry.gurus.some((g) => g.role === "guru");
}

/**
 * "Add publisher and guru": shown on a promo that has neither linked yet. The promo can still be viewed and edited;
 * writers get the link to the registry pickers (Breakdown tab, Publisher, publication and gurus).
 */
export function MissingLinksNotice({ promoId, writable }: { promoId: string; writable: boolean }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#fedf89] bg-[#fffaeb] px-4 py-3 text-sm text-[#93370d]">
      <span>
        <span className="font-semibold">Add publisher and guru.</span> Every promo needs its publisher and at least one guru from the Publications
        registry.
      </span>
      {writable ? (
        <a href={`/promo-studio/${promoId}?tab=breakdown&links=1#registry`} className="inline-flex min-h-11 items-center rounded-md bg-accent px-3.5 text-sm font-semibold text-white hover:opacity-90">
          Add publisher and guru
        </a>
      ) : null}
    </div>
  );
}
