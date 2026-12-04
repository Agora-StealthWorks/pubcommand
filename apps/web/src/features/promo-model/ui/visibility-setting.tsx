import { VISIBILITY_LABEL, type VisibilityState } from "../visibility-core";
import { VisibilitySelect } from "./visibility-select";

/**
 * The promo's Visibility setting (console, platform admins only): the dropdown with "(default)" and "Reset to default",
 * shown in the promo's own settings (More → Details on the record, Settings on a shared promo), never in the directory table.
 */
export function VisibilitySetting({ promoId, state, returnTo }: { promoId: string; state: VisibilityState; returnTo: string }) {
  return (
    <div id="visibility" className="max-w-3xl scroll-mt-4 rounded-xl border border-line bg-white p-5">
      {state.source === "draft" ? (
        <p className="text-sm">
          Visibility: <span className="font-semibold text-ink">{VISIBILITY_LABEL.organization}</span> (draft: fixed until it goes live)
        </p>
      ) : (
        <VisibilitySelect promoId={promoId} state={state} returnTo={returnTo} />
      )}
      <p className="mt-1 text-xs text-muted">Who sees this promo. Platform admins only; saved as soon as you choose.</p>
    </div>
  );
}

/** A small read-only line for the promo's header: the visibility in effect, with a link to where it is changed. */
export function VisibilityLine({ state, changeHref }: { state: VisibilityState; changeHref: string }) {
  return (
    <p className="text-xs text-muted">
      Visibility: <span className="font-semibold text-ink">{VISIBILITY_LABEL[state.value]}</span>
      {state.source === "default" ? " (default)" : state.source === "draft" ? " (draft)" : ""}
      {" · "}
      <a href={changeHref} className="font-semibold text-accent hover:underline">Change in settings</a>
    </p>
  );
}
