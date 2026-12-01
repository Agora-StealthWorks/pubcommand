/**
 * "How the model works" on the console's Promo Model page: the model versions with their five-period numbers, and what
 * the production model is made of. Read at runtime from `promo_model_versions` and the model artifacts, never typed in.
 */
import { platformTx } from "@pubcommand/db";
import { isModelVersion, loadModelArtifact, MODEL_VERSIONS, PRODUCTION_MODEL_VERSION } from "../artifacts";
import { QUESTIONS } from "../readers/rubrics";
import { normalizeValidation, V1_DOC_VALIDATION, withFallback, type Validation } from "./validation";

export type VersionSummary = {
  id: string;
  status: string;
  promotedAt: Date | null;
  validation: (Validation & { filledFrom: string | null }) | null;
};

export type Composition = {
  version: string;
  weights: { a: number; b: number; c: number; d: number; productAverage: number; ph: number };
  inputs: { full: number; second: number; opening: number; traits: number; products: number };
  questions: { r1: number; r2: number; opening: number };
  productK: number;
  copyOnlyBelow: number;
};

export type Overview = { versions: VersionSummary[]; composition: Composition | null; productionId: string };

export async function loadOverview(): Promise<Overview> {
  const rows = await platformTx((tx) => tx.promoModelVersion.findMany({ select: { id: true, status: true, metrics: true, promotedAt: true, createdAt: true }, orderBy: { createdAt: "asc" } })).catch(() => []);
  const production = rows.find((r) => r.status === "production" && isModelVersion(r.id))?.id ?? PRODUCTION_MODEL_VERSION;
  const ids = [...new Set([...rows.map((r) => r.id), ...MODEL_VERSIONS])];
  const versions: VersionSummary[] = [];
  for (const id of ids) {
    const row = rows.find((r) => r.id === id);
    const art = isModelVersion(id) ? ((await loadModelArtifact(id).catch(() => null)) as unknown as Record<string, unknown> | null) : null;
    const own = normalizeValidation(art?.validation, `the ${id} artifact's validation block`) ?? normalizeValidation(row?.metrics, `promo_model_versions.metrics for ${id}`);
    versions.push({ id, status: row?.status ?? "not registered", promotedAt: row?.promotedAt ?? null, validation: withFallback(own, id === "v1" ? V1_DOC_VALIDATION : null) });
  }
  const art = await loadModelArtifact(isModelVersion(production) ? production : PRODUCTION_MODEL_VERSION).catch(() => null);
  const composition: Composition | null = art
    ? {
        version: art.version,
        weights: art.weights,
        inputs: {
          full: art.parts.a.features.length,
          second: art.parts.b.features.length,
          opening: art.parts.c.features.length,
          traits: art.parts.d.features.filter((f) => f !== "is_backend").length,
          products: Object.keys(art.productAverage.products).length,
        },
        questions: { r1: QUESTIONS.r1.length, r2: QUESTIONS.r2.length, opening: QUESTIONS.opening.length },
        productK: art.productAverage.k,
        copyOnlyBelow: art.copyOnlyBelowProductCount,
      }
    : null;
  return { versions, composition, productionId: production };
}
