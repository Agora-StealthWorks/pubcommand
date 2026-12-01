import { tenantDb } from "@pubcommand/db";

/**
 * Who pays for AI spent on a record that belongs to another organization: the admin console acting on any
 * organization's promo (promos/record-scope.ts). The usage is logged on `organizationId` (the console workspace), with
 * the owning organization and the promo in the row's metadata.
 */
export type AiChargeTo = { organizationId: string; promoId?: string | null };

/**
 * Record tokens for one AI call so cost is visible per org and app. Never throws. With `chargeTo` (and a different
 * organization), the row goes to `chargeTo.organizationId` with `{ ownerOrganizationId, promoId, via: "console" }`.
 */
export async function logAiUsage(input: {
  organizationId: string;
  moduleId: string;
  feature: string;
  actorId: string | null;
  usage: { model: string; inputTokens: number; outputTokens: number };
  chargeTo?: AiChargeTo | null;
}): Promise<void> {
  const charged = input.chargeTo && input.chargeTo.organizationId !== input.organizationId ? input.chargeTo : null;
  const organizationId = charged?.organizationId ?? input.organizationId;
  await tenantDb(organizationId)
    .aiUsageLog.create({
      data: {
        organizationId,
        moduleId: input.moduleId,
        feature: input.feature,
        model: input.usage.model,
        inputTokens: input.usage.inputTokens,
        outputTokens: input.usage.outputTokens,
        createdById: input.actorId,
        ...(charged ? { metadata: { ownerOrganizationId: input.organizationId, promoId: charged.promoId ?? null, via: "console" } } : {}),
      },
    })
    .catch((error) => console.error("[ai-usage] could not log usage", error));
}
