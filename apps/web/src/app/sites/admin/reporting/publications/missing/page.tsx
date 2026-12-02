import { loadPublicationTypes } from "@/features/publication-types/store";
import { pickerTypes } from "@/features/publication-types/core";
import { platformCan, PLATFORM_PERMISSIONS } from "@pubcommand/core";
import { platformTx } from "@pubcommand/db";
import Link from "next/link";
import { Denied, Flash } from "@/components/ui";
import { readSession, readStaff } from "@/lib/auth";
import { pubSizeReport } from "@/features/reporting/pub-sizes";
import { addSizePublicationAction } from "@/server/reporting-actions";

export const dynamic = "force-dynamic";

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Pub codes in the list size sheet that no Publications registry record has: add each one to the registry here. */
export default async function MissingPublicationsPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const types = await loadPublicationTypes();
  // The sheet's type ("Front-End", "Pro"…) matched against the list's names and keys; else front / back by its wording.
  const offered = pickerTypes(types);
  const sheetTypeKey = (sheetType: string) => {
    const key = norm(sheetType ?? "");
    const hit = key ? offered.find((t) => norm(t.label) === key || norm(t.key) === key) : undefined;
    if (hit) return hit.key;
    return /front/i.test(sheetType) ? "front_end" : /back/i.test(sheetType) ? "back_end" : "";
  };
  const query = await searchParams;
  const auth = await readSession();
  const staff = auth.user ? await readStaff(auth.user.id) : null;
  if (!staff || !platformCan(staff.role, PLATFORM_PERMISSIONS.viewReporting)) return <Denied />;
  const canAdd = platformCan(staff.role, PLATFORM_PERMISSIONS.manageReporting);
  const [{ rows }, publishers] = await Promise.all([
    pubSizeReport(),
    platformTx((tx) =>
      tx.ispyPublisher.findMany({
        where: { deletedAt: null },
        orderBy: { name: "asc" },
        select: { id: true, name: true, aliases: true, brands: { where: { deletedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true } } },
      }),
    ),
  ]);
  const missing = rows.filter((r) => !r.publication);
  return (
    <div className="min-w-0">
      <Flash error={query.error} notice={query.notice} />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-2xl text-sm text-muted">
          These pub codes are in the list size sheet but no publication in the Publications registry has them. Add each one to the registry (or give an existing registry publication the code in Console → Publications); its list size then shows under its registry name.
        </p>
        <Link href="/reporting/publications" className="inline-flex min-h-10 items-center rounded-lg border border-line bg-white px-3 text-sm font-semibold">← Publication size</Link>
      </div>
      {missing.length === 0 ? <p className="rounded-xl border border-line bg-white p-6 text-sm text-muted">Every pub code in the sheet is in the registry.</p> : null}
      <div className="flex flex-col gap-3">
        {missing.map((r) => {
          const guess = publishers.find((p) => norm(p.name) === norm(r.sheet.publisher) || p.aliases.some((a) => norm(a) === norm(r.sheet.publisher)));
          const ownerName = r.sheet.owner.replace(/^\S+\s*-\s*/, "");
          const brandGuess = guess?.brands.find((b) => norm(b.name) === norm(ownerName));
          const name = r.sheet.name.replace(new RegExp(`^${r.code}\\s*-\\s*`, "i"), "").trim() || r.code;
          return (
            <form key={r.code} action={addSizePublicationAction} className="grid gap-3 rounded-xl border border-line bg-white p-4 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
              <input type="hidden" name="code" value={r.code} />
              <div className="sm:col-span-4 flex flex-wrap items-baseline gap-x-3 text-sm">
                <strong>{r.code}</strong>
                <span>{r.sheet.name}</span>
                <span className="text-muted">
                  {r.sheet.type || "—"} · {r.sheet.publisher || "—"} · {r.sheet.owner || "—"} · {r.size.toLocaleString("en-US")} customers
                </span>
              </div>
              <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-muted">
                Publication name
                <input name="name" defaultValue={name} className="pc-control" required maxLength={200} />
              </label>
              <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-muted">
                Publisher {guess ? null : <span className="font-normal">(no match for &quot;{r.sheet.publisher}&quot;)</span>}
                <select name="publisher" defaultValue={guess?.id ?? ""} className="pc-control" required>
                  <option value="">Choose…</option>
                  {publishers.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </label>
              <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-muted">
                Brand (optional)
                <select name="brand" defaultValue={brandGuess?.id ?? ""} className="pc-control">
                  <option value="">None</option>
                  {publishers.map((p) =>
                    p.brands.length ? (
                      <optgroup key={p.id} label={p.name}>
                        {p.brands.map((b) => (
                          <option key={b.id} value={b.id}>{b.name}</option>
                        ))}
                      </optgroup>
                    ) : null,
                  )}
                </select>
              </label>
              <div className="flex flex-col gap-1">
                <select name="funnel" defaultValue={sheetTypeKey(r.sheet.type)} className="pc-control" aria-label="Publication type">
                  <option value="">Not set</option>
                  {offered.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
                </select>
                {canAdd ? <button className="inline-flex min-h-10 items-center justify-center rounded-lg bg-accent px-3 text-sm font-semibold text-white">Add to registry</button> : null}
              </div>
            </form>
          );
        })}
      </div>
    </div>
  );
}
