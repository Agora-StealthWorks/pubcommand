import { can, type AccessSubject } from "@pubcommand/core";

/**
 * The brands whose Calendar this person may read: every brand of the organization where `editorial.read` is allowed
 * for that brand (brand-scoped roles, brand memberships and exclusions all count). The current brand is always
 * first. "All brands in this organization" is offered only when more than one remains.
 */
export function readableCalendarBrands<B extends { id: string; name: string }>(
  subject: AccessSubject,
  organizationId: string,
  current: B,
  brands: readonly B[],
): { brands: B[]; canAll: boolean } {
  const readable = brands.filter((b) => b.id !== current.id && can(subject, "editorial.read", { organizationId, brandId: b.id }));
  const list = [current, ...readable];
  return { brands: list, canAll: list.length > 1 };
}
