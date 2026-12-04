"use client";

/**
 * The Send stats period picker: the same select as Analytics' period control, applied as soon as it changes.
 * Other query values (`to`) are kept as hidden fields; the page goes back to 1.
 */
export function PeriodSelect({ name, value, options, keep }: { name: string; value: string; options: { value: string; label: string }[]; keep: Record<string, string | undefined> }) {
  return (
    <form method="get" className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-white p-3">
      {Object.entries(keep).map(([key, v]) => (v ? <input key={key} type="hidden" name={key} value={v} /> : null))}
      <select className="pc-control" name={name} defaultValue={value} aria-label="Period" onChange={(e) => e.currentTarget.form?.requestSubmit()}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <noscript>
        <button type="submit" className="pc-control">
          Show
        </button>
      </noscript>
    </form>
  );
}
