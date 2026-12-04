import Link from "next/link";
import type { CalendarRegistry } from "./registry-links-core";
import { Field } from "./ui";

/**
 * The event and issue forms' pickers for the organization's own Publications registry records. They offer only the
 * registry (plus whatever the record already links), and the save checks the ids again (registry-links-core.ts).
 */

type Named = { id: string; name: string };

const withCurrent = <T extends Named>(options: T[], current: T | null | undefined): T[] => (current && !options.some((o) => o.id === current.id) ? [...options, current] : options);

export function PublicationPicker({ registry, value, hint }: { registry: CalendarRegistry; value?: { id: string; name: string; code: string | null } | null; hint?: string }) {
  const options = withCurrent(registry.publications, value ?? null);
  return (
    <Field label="Publication" hint={hint ?? "From your organization's publications (Publications registry)."}>
      <select name="publicationId" className="pc-control w-full" defaultValue={value?.id ?? ""}>
        <option value="">No publication</option>
        {options.map((p) => (
          <option key={p.id} value={p.id}>
            {p.code ? `${p.code} · ${p.name}` : p.name}
          </option>
        ))}
      </select>
    </Field>
  );
}

/** Host gurus as checkboxes (name guruIds), then the typed guest hosts (name hosts). */
export function HostPicker({ registry, gurus, guestHosts, unreviewed }: { registry: CalendarRegistry; gurus: Named[]; guestHosts: string[]; unreviewed: boolean }) {
  const options = gurus.reduce<Named[]>((all, g) => withCurrent(all, g), registry.gurus.map((g) => ({ id: g.id, name: g.name })));
  const chosen = new Set(gurus.map((g) => g.id));
  return (
    <div className="space-y-3 sm:col-span-2">
      <fieldset>
        <legend className="text-sm font-medium">Hosts</legend>
        {options.length ? (
          <div className="mt-1 flex max-h-48 flex-wrap gap-x-4 gap-y-1 overflow-y-auto rounded-md border border-line p-2">
            {options.map((g) => (
              <label key={g.id} className="inline-flex min-h-11 items-center gap-2 text-sm">
                <input type="checkbox" name="guruIds" value={g.id} defaultChecked={chosen.has(g.id)} /> {g.name}
              </label>
            ))}
          </div>
        ) : (
          <p className="mt-1 text-xs text-muted">No gurus yet. Gurus come from your publications in the Publications registry.</p>
        )}
      </fieldset>
      <Field label="Guest hosts" hint="People who are not one of your gurus. Separate names with commas. A name that is one of your gurus is ticked for you when you save.">
        <input name="hosts" className="pc-control w-full" defaultValue={guestHosts.join(", ")} maxLength={600} />
      </Field>
      {unreviewed && guestHosts.length ? <NotLinkedNote names={guestHosts} /> : null}
    </div>
  );
}

/** The issue's guru (name guruId), its list (name listId) and the typed writer (name writer). */
export function IssuePeoplePickers({
  registry,
  guru,
  list,
  registryPublicationId,
  writer,
  unreviewed,
}: {
  registry: CalendarRegistry;
  guru: Named | null;
  list: Named | null;
  registryPublicationId: string | null;
  writer: string | null;
  unreviewed: boolean;
}) {
  const gurus = withCurrent(
    registry.gurus.map((g) => ({ id: g.id, name: g.name })),
    guru,
  );
  // Every list of the brand's publications, grouped by publication; the save keeps only a list of the issue's publication.
  const pubName = new Map(registry.publications.map((p) => [p.id, p.code ? `${p.code} · ${p.name}` : p.name]));
  const lists = registry.lists.filter((l) => !registryPublicationId || l.publicationId === registryPublicationId);
  const currentListMissing = list && !lists.some((l) => l.id === list.id);
  return (
    <>
      <Field label="Guru" hint="Who the issue is by, from your organization's gurus.">
        <select name="guruId" className="pc-control w-full" defaultValue={guru?.id ?? ""}>
          <option value="">No guru</option>
          {gurus.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Writer (if not a guru)" hint="A guru's name typed here is linked to the guru when you save.">
        <input name="writer" className="pc-control w-full" maxLength={120} defaultValue={writer ?? ""} />
      </Field>
      <Field label="List" hint="The list it mails to. Lists of the issue's publication.">
        <select name="listId" className="pc-control w-full" defaultValue={list?.id ?? ""}>
          <option value="">No list</option>
          {currentListMissing ? <option value={list.id}>{list.name}</option> : null}
          {lists.map((l) => (
            <option key={l.id} value={l.id}>
              {registryPublicationId ? l.name : `${l.name} (${pubName.get(l.publicationId) ?? "publication"})`}
            </option>
          ))}
        </select>
      </Field>
      {unreviewed && writer ? (
        <div className="sm:col-span-2">
          <NotLinkedNote names={[writer]} />
        </div>
      ) : null}
    </>
  );
}

function NotLinkedNote({ names }: { names: string[] }) {
  return (
    <p className="rounded-lg bg-[#fff7e6] px-3 py-2 text-xs text-[#7a4b00]">
      Not linked yet: {names.join(", ")}. Pick the guru instead, or keep the name as typed. All of these are on{" "}
      <Link href="/editorial/setup?tab=links" className="font-semibold underline">
        Setup → Needs linking
      </Link>
      .
    </p>
  );
}
