/**
 * Sharing sent promos between organizations (docs/PROMO-MODEL.md, "Promos other organizations have sent").
 *
 * An organization sees another organization's promo (read-only, no money) only when all of these hold:
 * - the platform setting "Organizations can see promos other organizations have already sent" is on
 *   (platform_settings key `promo_model.share_sent_promos`, console → Promo Model → Sharing; default on);
 * - the owning organization shares its sent promos (org_settings.share_sent_promos, Settings → General; default on);
 * - the promo is SENT (SENT_RULE below), live and not merged, internal or affiliate (market promos are the Market tab),
 *   and not in the console workspace;
 * - its registry publisher is not hidden from the viewer (iSpy "hide from other organizations").
 * The copy (versions, breakdown, copy factors) is shown only when the owner also shares the copy
 * (org_settings.share_sent_promo_copy; default on). Reads go through platformTx with these filters written out; RLS is
 * never widened.
 */
import { appendOrgAudit, appendPlatformAudit, platformTx, rawPrisma, tenantDb } from "@pubcommand/db";

export const PROMO_SHARING_SETTING = "promo_model.share_sent_promos";

/** The one rule for "sent", in plain words (shown in the settings and the docs). */
export const SENT_RULE =
  "A promo counts as sent when Reporting (not the testbed) has a first sale for its creative code, or its mail month is before the current month.";

/** The platform switch (default on when never set). */
export async function readPlatformSharing(): Promise<boolean> {
  const row = await rawPrisma().platformSetting.findUnique({ where: { key: PROMO_SHARING_SETTING } }).catch(() => null);
  const value = row?.value as { enabled?: unknown } | null | undefined;
  return typeof value?.enabled === "boolean" ? value.enabled : true;
}

/** Turn the platform switch on or off (platform admins; audited). */
export async function setPlatformSharing(enabled: boolean, actorId: string | null): Promise<void> {
  const before = await readPlatformSharing();
  const value = { enabled };
  await rawPrisma().platformSetting.upsert({
    where: { key: PROMO_SHARING_SETTING },
    create: { key: PROMO_SHARING_SETTING, value, updatedById: actorId },
    update: { value, updatedById: actorId },
  });
  await appendPlatformAudit({ actorId, action: "promo_model.sharing_set", targetType: "platform_setting", targetId: PROMO_SHARING_SETTING, metadata: { enabled, previous: before } });
}

export type OrgSharing = { shareSentPromos: boolean; shareSentPromoCopy: boolean };

/** One organization's sharing choices (defaults on when it has no settings row). */
export async function readOrgSharing(organizationId: string): Promise<OrgSharing> {
  const row = await tenantDb(organizationId).orgSettings.findFirst({ where: { organizationId }, select: { shareSentPromos: true, shareSentPromoCopy: true } });
  return { shareSentPromos: row?.shareSentPromos ?? true, shareSentPromoCopy: row?.shareSentPromoCopy ?? true };
}

/** Save an organization's sharing choices (org admins; audited on the organization). */
export async function setOrgSharing(organizationId: string, next: OrgSharing, actorId: string | null): Promise<void> {
  const before = await readOrgSharing(organizationId);
  const db = tenantDb(organizationId);
  const updated = await db.orgSettings.updateMany({ where: { organizationId }, data: next });
  if (updated.count === 0) {
    const org = await platformTx((tx) => tx.organization.findUnique({ where: { id: organizationId }, select: { name: true } }));
    await db.orgSettings.create({ data: { organizationId, displayName: org?.name ?? "Organization", ...next } });
  }
  await appendOrgAudit(organizationId, {
    actorId,
    action: "org_settings.promo_sharing_set",
    targetType: "org_setting",
    targetId: organizationId,
    metadata: { ...next, previous: before },
  });
}
