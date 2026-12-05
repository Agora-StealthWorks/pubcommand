import type { Prisma } from "@prisma/client";

/** The content restrictions every brand starts with (Settings → Calendar → Content restrictions). */
export const DEFAULT_CONTENT_RESTRICTIONS = ["Unlimited", "Pro"] as const;

/**
 * Give a new brand its starting content restriction list. Called where brands are made (sign-up provisioning,
 * Settings → Brands, the registry, the console agent), inside the caller's transaction or client. Does nothing for a
 * brand that already has a list. Returns how many entries were added.
 */
export async function seedContentRestrictions(tx: Prisma.TransactionClient, organizationId: string, brandId: string): Promise<number> {
  const result = await tx.calendarContentRestriction.createMany({
    data: DEFAULT_CONTENT_RESTRICTIONS.map((name, i) => ({ organizationId, brandId, name, sortOrder: i })),
    skipDuplicates: true,
  });
  return result.count;
}
