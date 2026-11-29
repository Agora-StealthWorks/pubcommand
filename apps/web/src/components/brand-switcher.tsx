"use client";

import { useId } from "react";
import { setBrand } from "@/server/org-actions";

/**
 * Picks the publisher brand you are working in (top bar; in the phone menu on small screens).
 * Saves as soon as it changes. The brand's logo is in the sidebar, under PubCommand's.
 */
export function BrandSwitcher({ brands, current }: { brands: { id: string; name: string }[]; current: string | null }) {
  const id = useId();
  if (brands.length === 0) return null;
  const box = "flex min-h-11 min-w-0 max-w-[14rem] flex-col justify-center rounded-lg border border-line bg-white px-2.5 py-1";
  const label = "block text-[10px] font-medium uppercase leading-3 tracking-wide text-muted";
  if (brands.length === 1) {
    return (
      <div className={box}>
        <span className={label}>Brand</span>
        <span className="block truncate text-sm font-semibold text-ink">{brands[0]!.name}</span>
      </div>
    );
  }
  return (
    <form action={setBrand} className={box}>
      <label className={label} htmlFor={id}>
        Brand
      </label>
      <select
        id={id}
        name="brandId"
        defaultValue={current ?? ""}
        onChange={(event) => event.currentTarget.form?.requestSubmit()}
        className="min-h-6 w-full min-w-0 truncate rounded border-0 bg-transparent p-0 text-sm font-semibold text-ink"
      >
        {brands.map((brand) => (
          <option key={brand.id} value={brand.id}>
            {brand.name}
          </option>
        ))}
      </select>
    </form>
  );
}
