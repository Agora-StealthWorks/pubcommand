/**
 * The one file that connects the promo record page to the Promo Model pipeline: the view loader
 * (`../view.ts`, may return null) and the server actions (`../actions.ts`).
 *
 * The actions are server actions posted as forms. Field names the UI sends (all include `promoId`):
 * - addDraft: `file` (one Word/PDF/scanned PDF, or several page images/screenshots) or `text` (pasted; `pasted`
 *   also accepted), `label`, `whatChanged` (added to the label), `mailMonth` (YYYY-MM), `next` = "score" | "lab" | "save"
 *   ("lab" saves, then opens a new Copy lab comparison of the current version and the draft).
 * - scoreNow: `versionId` (the version being viewed; empty = the newest).
 * - updateBreakdown: `versionId`, `about`, `bigIdea`, `mechanism`, `expert`, `product`, `price`, `payment`,
 *   `premiums` (one per line), `guarantee`, `urgency`, `teasedWhat`, `teasedGuess`, `teasedConfidence` ("high" | "medium" | "low" | "").
 * - setPromoModelFields: `bucket` ("front_end" | "back_end" | ""), `creativeCode`, `mailMonth` (YYYY-MM). The product
 *   is derived from the creative code and shown read-only.
 * - linkPromoRegistryAction: `publisherId`, `publicationId`, `guruId` (repeated): registry ids (Publications registry).
 * Each redirects back to `/promo-studio/<promoId>?…` with `notice` or `error` (the same path on org and admin hosts).
 */
export type PromoFormAction = (formData: FormData) => Promise<void>;

export { loadPromoModelView } from "../view";
export { addDraft, linkPromoRegistryAction, scoreNow, setPromoModelFields, updateBreakdown } from "../actions";
export { loadPromoRegistry, loadRegistryIndex, orgRegistry } from "../registry-links";
