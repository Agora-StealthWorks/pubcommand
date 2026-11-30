/**
 * The one file that connects the promo record page to the Promo Model pipeline.
 *
 * Until the pipeline branch is merged these are stubs that throw "not wired". To connect, replace
 * this file's body with:
 *
 *   export { loadPromoModelView } from "../view";
 *   export { addDraft, scoreNow, updateBreakdown, setPromoModelFields } from "../actions";
 *
 * The actions are server actions posted as forms. Field names the UI sends (all include `promoId`):
 * - addDraft: `file` (one or more: Word, PDF, scanned PDF, page images, screenshots) or `text` (pasted),
 *   `label`, `whatChanged`, `mailMonth` (YYYY-MM), `next` = "score" | "lab" | "save".
 * - scoreNow: `versionId` (the version being viewed; empty = the newest).
 * - updateBreakdown: `versionId`, `about`, `bigIdea`, `mechanism`, `expert`, `product`, `price`, `payment`,
 *   `premiums` (one per line), `guarantee`, `urgency`, `teasedWhat`, `teasedGuess`, `teasedConfidence` ("high" | "medium" | "low" | "").
 * - setPromoModelFields: `bucket` ("front_end" | "back_end" | ""), `product`, `creativeCode`, `mailMonth` (YYYY-MM).
 * Each should redirect back to `/promo-studio/<promoId>?tab=…` with `notice` or `error`, like the promos actions.
 */
import type { PromoModelView } from "../view-types";

export type PromoFormAction = (formData: FormData) => Promise<void>;

function notWired(name: string): never {
  throw new Error(`Promo Model ${name} is not wired: connect apps/web/src/features/promo-model/ui/data.ts`);
}

export async function loadPromoModelView(organizationId: string, brandId: string, promoId: string, versionId?: string): Promise<PromoModelView | null> {
  void organizationId;
  void brandId;
  void promoId;
  void versionId;
  return notWired("loadPromoModelView");
}

export const addDraft: PromoFormAction = async () => notWired("addDraft");
export const scoreNow: PromoFormAction = async () => notWired("scoreNow");
export const updateBreakdown: PromoFormAction = async () => notWired("updateBreakdown");
export const setPromoModelFields: PromoFormAction = async () => notWired("setPromoModelFields");
