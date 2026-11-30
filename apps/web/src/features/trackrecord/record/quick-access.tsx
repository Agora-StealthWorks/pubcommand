"use client";

import { useRouter } from "next/navigation";

/** "Quick access: Pick a service" — every tracked publication, grouped by type; picking one opens its record. */
export function QuickAccess({ groups }: { groups: { label: string; items: { href: string; name: string }[] }[] }) {
  const router = useRouter();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <label htmlFor="track-quick-access" className="text-sm font-semibold">
        Quick access:
      </label>
      <select
        id="track-quick-access"
        className="pc-control min-w-0 max-w-full sm:min-w-[260px]"
        defaultValue=""
        onChange={(event) => {
          if (event.target.value) router.push(event.target.value);
        }}
      >
        <option value="">Pick a service</option>
        {groups.map((group) => (
          <optgroup key={group.label} label={group.label}>
            {group.items.map((item) => (
              <option key={item.href} value={item.href}>
                {item.name}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </div>
  );
}
