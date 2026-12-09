import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { tenantDb } from "@pubcommand/db";
import { membersPage } from "@/features/websites/members-area";
import { MembersShell, fmtDate } from "@/features/websites/site-view";
import { DISPLAY_NAME_ERRORS, DISPLAY_NAME_MAX, DISPLAY_NAME_MIN, defaultDisplayName, displayNameRetryAt, splitName } from "@/features/websites/member-name";
import { PASSWORD_FORM_ERRORS, PASSWORD_MIN, entitlementActive } from "../../../../../../../../../../../modules/websites/content";

type Params = Promise<{ slug: string; siteSlug: string }>;

export const metadata: Metadata = { title: { absolute: "Account" }, robots: { index: false } };

export default async function MemberAccount({ params, searchParams }: { params: Params; searchParams: Promise<{ error?: string; password?: string; profile?: string; profileError?: string }> }) {
  const { slug, siteSlug } = await params;
  const query = await searchParams;
  const area = await membersPage(slug, siteSlug, "/my/account");
  if (!area) notFound();
  const { loaded, member } = area;
  const { base, timeZone, now, site } = loaded;
  const db = tenantDb(loaded.organizationId);
  const [products, signups, profile] = await Promise.all([
    db.webProduct.findMany({ where: { siteId: site.id }, select: { id: true, name: true } }),
    db.webSignup.findMany({ where: { siteId: site.id, email: member.email, status: "subscribed" }, select: { publicationId: true } }),
    db.webMember.findFirst({ where: { id: member.id, siteId: site.id }, select: { name: true, displayName: true, avatarAssetId: true, avatarColor: true, displayNameChangedAt: true } }),
  ]);
  const names = splitName(profile?.name ?? member.name);
  const nameWait = displayNameRetryAt(profile?.displayNameChangedAt ?? null, now);
  return (
    <MembersShell loaded={loaded} member={member} active="account">
      <section className="welcome dark" style={{ paddingBottom: 30 }}>
        <div className="wrap">
          <span className="label gold">Account</span>
          <h1>{member.name || member.email}</h1>
          <p>{member.email} · member since {fmtDate(member.createdAt, timeZone)}</p>
        </div>
      </section>
      <div className="wrap grid2" style={{ padding: "30px 16px 60px" }}>
        <div className="panel">
          <div className="ph2"><h2>Subscriptions</h2></div>
          {member.entitlements.map((entitlement) => {
            const on = entitlementActive(entitlement, now);
            return (
              <div key={entitlement.id} className="iss">
                <span className="d">{on ? (entitlement.status === "past_due" ? "Payment due" : "Active") : "Ended"}</span>
                <h4>{products.find((product) => product.id === entitlement.productId)?.name ?? "Subscription"}</h4>
                <span style={{ fontSize: 13, color: "var(--muted)" }}>{entitlement.endsAt ? `to ${fmtDate(entitlement.endsAt, timeZone)}` : "no end date"}</span>
              </div>
            );
          })}
          {member.entitlements.length === 0 ? <p style={{ color: "var(--muted)" }}>You have no active subscriptions.</p> : null}
          <h3 className="osw" style={{ fontSize: 16, color: "var(--navy)", margin: "24px 0 8px" }}>Free newsletters</h3>
          <p style={{ color: "var(--muted)", margin: 0 }}>
            {signups.map((row) => loaded.publications.find((pub) => pub.id === row.publicationId)?.name).filter(Boolean).join(", ") || "None yet."}{" "}
            <a href={`${base}/newsletters`} style={{ color: "var(--dgold)", fontWeight: 600 }}>Add more</a>
          </p>
        </div>
        <div className="panel" id="profile">
          <div className="ph2"><h2>Chat profile</h2></div>
          <p style={{ color: "var(--muted)", marginTop: 0, fontSize: 14 }}>How you appear in live rooms and chat. Other viewers see your display name and picture, never your email.</p>
          {query.profile === "saved" ? <p className="note-ok">Your profile is saved.</p> : null}
          {query.profileError && DISPLAY_NAME_ERRORS[query.profileError] ? <p className="note-err">{DISPLAY_NAME_ERRORS[query.profileError]}</p> : null}
          <form method="post" action={`${base}/my/account/profile`} encType="multipart/form-data" className="pwform">
            <label htmlFor="first-name">First name</label>
            <input id="first-name" className="field" name="firstName" defaultValue={names.firstName} maxLength={60} autoComplete="given-name" />
            <label htmlFor="last-name">Last name</label>
            <input id="last-name" className="field" name="lastName" defaultValue={names.lastName} maxLength={60} autoComplete="family-name" />
            <label htmlFor="display-name">Display name</label>
            <input id="display-name" className="field" name="displayName" defaultValue={profile?.displayName ?? ""} minLength={DISPLAY_NAME_MIN} maxLength={DISPLAY_NAME_MAX} placeholder={defaultDisplayName(profile?.name ?? member.name) || "Your name"} />
            <span style={{ fontSize: 13, color: "var(--muted)" }}>
              Leave empty to show &ldquo;{defaultDisplayName(profile?.name ?? member.name) || "first name and last initial"}&rdquo;. You can change it once a day{nameWait ? `; next change after ${fmtDate(nameWait, timeZone)}` : ""}.
            </span>
            <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <input type="checkbox" name="ownColor" defaultChecked={Boolean(profile?.avatarColor)} /> Choose the colour behind my initials
            </label>
            <input id="avatar-color" aria-label="Colour behind your initials" type="color" name="avatarColor" defaultValue={profile?.avatarColor ?? "#1f3a5f"} style={{ width: 60, height: 36, padding: 2 }} />
            <label htmlFor="photo">Picture (JPG, PNG or WebP, up to 2 MB)</label>
            {profile?.avatarAssetId ? <img src={`${base}/media/${profile.avatarAssetId}`} alt="Your picture" width={64} height={64} style={{ borderRadius: "50%", objectFit: "cover" }} /> : null}
            <input id="photo" type="file" name="photo" accept="image/jpeg,image/png,image/webp" />
            <button className="btn btn-navy">Save profile</button>
          </form>
          {profile?.avatarAssetId ? (
            <form method="post" action={`${base}/my/account/profile`}>
              <input type="hidden" name="removePhoto" value="1" />
              <button className="btn btn-line">Remove picture</button>
            </form>
          ) : null}
        </div>
        <div className="panel" id="password">
          <div className="ph2"><h2>Change password</h2></div>
          {query.password === "changed" || query.password === "set" ? <p className="note-ok">Your password is saved. Other devices were signed out.</p> : null}
          {query.error && PASSWORD_FORM_ERRORS[query.error] ? <p className="note-err">{PASSWORD_FORM_ERRORS[query.error]}</p> : null}
          <form method="post" action={`${base}/my/account/password`} className="pwform">
            <input type="text" name="username" value={member.email} autoComplete="username" readOnly hidden />
            <label htmlFor="current-password">Current password</label>
            <input id="current-password" className="field" type="password" name="currentPassword" required maxLength={200} autoComplete="current-password" />
            <label htmlFor="new-password">New password</label>
            <input id="new-password" className="field" type="password" name="password" required minLength={PASSWORD_MIN} maxLength={200} autoComplete="new-password" />
            <label htmlFor="confirm-password">Type it again</label>
            <input id="confirm-password" className="field" type="password" name="confirm" required minLength={PASSWORD_MIN} maxLength={200} autoComplete="new-password" />
            <button className="btn btn-navy">Change password</button>
          </form>
          <p style={{ fontSize: 13, color: "var(--muted)" }}>
            Forgot it?{" "}
            <a href={`${base}/sign-in?forgot=1`} style={{ color: "var(--dgold)", fontWeight: 600 }}>
              Email me a link to set a new one
            </a>
          </p>
        </div>
        <div className="panel">
          <div className="ph2"><h2>Help</h2></div>
          <p style={{ color: "var(--muted)", marginTop: 0 }}>Questions about your subscription or billing?{site.supportEmail ? <> Email <a href={`mailto:${site.supportEmail}`} style={{ color: "var(--dgold)", fontWeight: 600 }}>{site.supportEmail}</a>.</> : " Contact customer service."}</p>
          <form method="post" action={`${base}/sign-out`}>
            <button className="btn btn-line">Sign out</button>
          </form>
        </div>
      </div>
    </MembersShell>
  );
}
