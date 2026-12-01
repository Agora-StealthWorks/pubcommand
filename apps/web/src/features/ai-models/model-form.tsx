import { resetFeatureModel, setFeatureModel } from "./actions";
import { SUGGESTED_MODELS } from "./features";

/** Change or reset one feature's model (server actions; works without JavaScript). */
export function ModelForm({ feature, current, adminModel, back, locked, listId }: { feature: string; current: string; adminModel: string | null; back: string; locked?: string; listId: string }) {
  if (locked) return <span className="text-xs text-muted" title={locked}>Locked</span>;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <form action={setFeatureModel} className="flex items-center gap-1.5">
        <input type="hidden" name="feature" value={feature} />
        <input type="hidden" name="back" value={back} />
        <input name="model" required defaultValue={adminModel ?? current} list={listId} aria-label={`Model for ${feature}`} className="w-52 max-w-full rounded-md border border-line px-2 py-1 font-mono text-xs" />
        <button type="submit" className="rounded-md border border-line bg-white px-2 py-1 text-xs font-medium hover:bg-canvas">
          Save
        </button>
      </form>
      {adminModel ? (
        <form action={resetFeatureModel}>
          <input type="hidden" name="feature" value={feature} />
          <input type="hidden" name="back" value={back} />
          <button type="submit" title="Go back to the default model" className="rounded-md px-2 py-1 text-xs text-muted hover:bg-canvas hover:text-ink">
            Reset
          </button>
        </form>
      ) : null}
    </div>
  );
}

export function ModelOptions({ id, extra = [] }: { id: string; extra?: string[] }) {
  return (
    <datalist id={id}>
      {[...new Set([...SUGGESTED_MODELS, ...extra])].map((model) => (
        <option key={model} value={model} />
      ))}
    </datalist>
  );
}
