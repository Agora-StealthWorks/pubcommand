import { resetFeatureModel, setFeatureModel } from "./actions";
import type { CatalogModel } from "./catalog";
import { ModelPicker } from "./model-picker";

/** Change or reset one feature's model: pick from every model on OpenRouter, then Save. */
export function ModelForm({ feature, label, current, adminModel, back, locked, claudeOnly, models }: { feature: string; label: string; current: string; adminModel: string | null; back: string; locked?: string; claudeOnly?: boolean; models: CatalogModel[] }) {
  if (locked) return <p className="text-sm text-muted">{locked}</p>;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <form action={setFeatureModel} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="feature" value={feature} />
        <input type="hidden" name="back" value={back} />
        <ModelPicker name="model" models={models} value={adminModel ?? current} claudeOnly={claudeOnly} label={`Model for ${label}`} />
        <button type="submit" className="min-h-10 rounded-md border border-line bg-white px-3 text-sm font-medium hover:bg-canvas">
          Save
        </button>
      </form>
      {adminModel ? (
        <form action={resetFeatureModel}>
          <input type="hidden" name="feature" value={feature} />
          <input type="hidden" name="back" value={back} />
          <button type="submit" title="Go back to the default model" className="min-h-10 rounded-md px-3 text-sm text-muted hover:bg-canvas hover:text-ink">
            Reset to default
          </button>
        </form>
      ) : null}
    </div>
  );
}
