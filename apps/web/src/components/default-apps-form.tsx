import { NICHE_LABELS, NICHES, type Niche } from "@pubcommand/core";
import { Button } from "@pubcommand/ui";

type FormAction = (formData: FormData) => void | Promise<void>;

/**
 * Admin → Apps → Defaults by niche: per niche, the apps a new organization (and its first brand)
 * starts with switched on. General is the fallback for a niche without its own list. Apps left
 * out start switched off; the organization can turn them on in Settings → Apps. Existing
 * organizations are not changed. Apps switched off for everyone stay off whatever is checked.
 */
export function DefaultAppsForm({
  modules,
  byNiche,
  ownLists,
  disabled,
  canEdit,
  action,
}: {
  modules: { id: string; name: string }[];
  /** The list each niche uses (its own, else General's). Null: never set, every plan app starts on. */
  byNiche: Record<Niche, string[] | null>;
  /** Niches with a list of their own. */
  ownLists: Niche[];
  /** Apps switched off for every organization. */
  disabled: string[];
  canEdit: boolean;
  action?: FormAction;
}) {
  const off = new Set(disabled);
  return (
    <section className="min-w-0 rounded-lg border border-line bg-white p-4">
      <h2 className="text-lg font-semibold">Default apps by niche</h2>
      <p className="mt-1 text-sm text-muted">
        The niche is chosen when the organization is created (it becomes its first brand&apos;s niche). Checked apps start switched on; unchecked apps start off and the organization can turn them on in Settings → Apps. A niche without its own list uses General. Existing organizations are not changed.
      </p>
      <div className="mt-3 space-y-3">
        {NICHES.map((niche) => {
          const saved = byNiche[niche];
          const own = ownLists.includes(niche);
          const on = new Set(saved ?? modules.map((module) => module.id));
          const summary = saved
            ? `${saved.length} of ${modules.length} apps on${own || niche === "general" ? "" : " (uses General)"}`
            : "Not set: every plan app starts on";
          return (
            <details key={niche} className="rounded-md border border-line" open={niche === "general"}>
              <summary className="flex min-h-11 cursor-pointer flex-wrap items-center gap-2 px-3 text-sm font-semibold">
                {NICHE_LABELS[niche]}
                <span className="font-normal text-muted">{summary}</span>
              </summary>
              <form action={action} className="border-t border-line p-3">
                <input type="hidden" name="niche" value={niche} />
                <fieldset disabled={!canEdit} className="flex flex-wrap gap-2">
                  <legend className="sr-only">Apps switched on by default for {NICHE_LABELS[niche]}</legend>
                  {modules.map((module) => (
                    <label
                      key={module.id}
                      htmlFor={`default-app-${niche}-${module.id}`}
                      className={`inline-flex min-h-11 items-center gap-2 rounded-full border border-line bg-white px-3 text-sm ${off.has(module.id) ? "opacity-60" : ""}`}
                    >
                      <input id={`default-app-${niche}-${module.id}`} type="checkbox" name="moduleId" value={module.id} defaultChecked={on.has(module.id)} className="h-5 w-5" />
                      {module.name}
                      {off.has(module.id) ? <span className="text-xs text-[#b42318]">off for everyone</span> : null}
                    </label>
                  ))}
                </fieldset>
                {canEdit ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button type="submit" className="w-full sm:w-auto">
                      Save {NICHE_LABELS[niche]} defaults
                    </Button>
                    {niche !== "general" && own ? (
                      <Button type="submit" name="useGeneral" value="1" variant="secondary" className="w-full sm:w-auto">
                        Use General instead
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </form>
            </details>
          );
        })}
      </div>
    </section>
  );
}
